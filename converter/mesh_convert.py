"""Convert oriented source meshes to certified normalized int16 triangle LODs."""

import numpy as np
import trimesh

from mesh_validation import LO_CHECK, TOLERANCE, VERSION, checker_prerequisites, validate

AXES = ("+x", "-x", "+y", "-y", "+z", "-z")


def soup(triangles):
    triangles = np.asarray(triangles, dtype=np.float64).reshape(-1, 3, 3)
    mesh = trimesh.Trimesh(vertices=triangles.reshape(-1, 3),
                           faces=np.arange(triangles.size // 3).reshape(-1, 3), process=False)
    _clean(mesh)
    return mesh


def _clean(mesh):
    mesh.merge_vertices(digits_vertex=12)
    mesh.update_faces(mesh.nondegenerate_faces(height=1e-10))
    mesh.update_faces(mesh.unique_faces())
    mesh.remove_unreferenced_vertices()
    if len(mesh.faces):
        trimesh.repair.fix_winding(mesh)
        trimesh.repair.fix_normals(mesh, multibody=True)
    return mesh


def normalize(mesh, forward, up):
    def axis(value):
        if value not in AXES:
            raise ValueError(f"invalid orientation axis: {value}")
        return np.eye(3)["xyz".index(value[1])] * (1 if value[0] == "+" else -1)

    f, u = axis(forward), axis(up)
    if np.dot(f, u):
        raise ValueError("forward and up must be perpendicular axes")
    triangles = np.asarray(mesh.triangles, dtype=np.float64)
    if not len(triangles) or not np.isfinite(triangles).all():
        raise ValueError("empty or non-finite source mesh")
    repaired = soup(triangles)
    if not len(repaired.faces):
        raise ValueError("source repair left no faces")
    oriented = np.asarray(repaired.triangles) @ np.stack((f, u, np.cross(f, u))).T
    points = oriented.reshape(-1, 3)
    center = (points.max(axis=0) + points.min(axis=0)) / 2
    radius = float(np.linalg.norm(points - center, axis=1).max())
    if not np.isfinite(radius) or radius <= 0:
        raise ValueError("source mesh has no finite extent")
    return soup((oriented - center) / radius), {"center": center.tolist(), "radius": radius}


def _decode(data):
    triangles = np.frombuffer(data, dtype="<i2").astype(np.float64).reshape(-1, 3, 3) / 32767
    return trimesh.Trimesh(vertices=triangles.reshape(-1, 3),
                           faces=np.arange(triangles.size // 3).reshape(-1, 3), process=False)



def _pack(mesh):
    if not len(mesh.faces):
        return b""
    quantized = np.rint(np.clip(np.asarray(mesh.triangles), -1, 1) * 32767).astype(np.int64)
    radius = np.linalg.norm(quantized.reshape(-1, 3), axis=1).max()
    if radius > 32767:
        quantized = np.rint(quantized * (32767 / radius)).astype(np.int64)
    if np.linalg.norm(quantized, axis=-1).max() > 32767:
        quantized = np.rint(quantized * (32766 / 32767)).astype(np.int64)
    return quantized.astype("<i2").tobytes()


def _encode(mesh):
    repaired = _decode(_pack(mesh))
    _clean(repaired)
    data = _pack(repaired)
    return data, _decode(data)


def _decimate(normalized, budget):
    if len(normalized.faces) <= budget:
        return normalized
    try:
        candidate = normalized.simplify_quadric_decimation(face_count=budget)
        if candidate is None:
            candidate = normalized
        _clean(candidate)
        if not len(candidate.faces):
            candidate = normalized
    except (ValueError, RuntimeError):
        candidate = normalized
    return candidate


def _cluster(mesh, cell):
    """Vertex clustering: every vertex moves to the mean of its grid cell, so no point moves more than a cell.
    Unlike quadric decimation, it keeps the open panels of a triangle soup in place."""
    keys = np.floor(mesh.vertices / cell).astype(np.int64)
    _, inverse, counts = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    inverse = inverse.reshape(-1)
    centers = np.zeros((len(counts), 3))
    np.add.at(centers, inverse, mesh.vertices)
    faces = inverse[mesh.faces]
    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
    return _clean(trimesh.Trimesh(vertices=centers / counts[:, None], faces=faces, process=False))


def _reduced_lo(normalized, hi, budget, prerequisites):
    """The fewest-triangle reduction that passes the low-detail check, never more triangles than the high level
    (the high level itself is a candidate); the source when none does."""
    ceiling = len(hi.faces)
    candidates = [hi] + [_decimate(normalized, budget * step) for step in (1, 2, 4)]
    candidates += [_cluster(normalized, cell) for cell in (0.04, 0.03, 0.02)]
    for candidate in sorted((c for c in candidates if 0 < len(c.faces) < len(normalized.faces)
                             and len(c.faces) <= ceiling), key=lambda c: len(c.faces)):
        data, decoded = _encode(candidate)
        certificate = validate(decoded, normalized, prerequisites=prerequisites, **LO_CHECK)
        if certificate["pass"] and certificate["reference_checked"]:
            return data, certificate
    data, decoded = _encode(normalized)
    certificate = validate(decoded, normalized, prerequisites=prerequisites, **LO_CHECK)
    return data, {**certificate, "retained_source_detail": True}


def _summary_certificate(certificates, transform):
    first = next(iter(certificates.values()))
    return {"pass": all(c["pass"] and c["reference_checked"]
                        for c in certificates.values()),
            "reference_checked": all(c["reference_checked"]
                                     for c in certificates.values()),
            "algorithm_version": VERSION, "encoding": "int16-triangles",
            "renderer_sha256": first["renderer_sha256"],
            "checker_sha256": first["checker_sha256"],
            "transform": transform, "validation": certificates}


def _checked(normalized, budget, prerequisites):
    """The budget's reduction under the recorded check; the source when the reduction fails it."""
    candidate = _decimate(normalized, budget)
    data, decoded = _encode(candidate)
    certificate = validate(decoded, normalized, TOLERANCE, prerequisites=prerequisites)
    if not certificate["pass"] and candidate is not normalized:
        data, decoded = _encode(normalized)
        certificate = {**validate(decoded, normalized, TOLERANCE, prerequisites=prerequisites),
                       "retained_source_detail": True}
    return data, certificate


def convert(mesh, forward, up, budgets=None):
    budgets = budgets or {"hi": 4000, "lo": 900}
    normalized, transform = normalize(mesh, forward, up)
    prerequisites = checker_prerequisites()
    outputs, certificates = {}, {}
    for lod, budget in budgets.items():
        if lod == "lo":
            data, certificate = _reduced_lo(normalized, _decode(outputs["hi"]), budget, prerequisites)
        else:
            data, certificate = _checked(normalized, budget, prerequisites)
        if not certificate["pass"] or not certificate["reference_checked"]:
            raise ValueError(f"{lod} output failed validation: " +
                             "; ".join(certificate.get("errors", ["reference not checked"])))
        outputs[lod] = data
        certificates[lod] = certificate
    return outputs, _summary_certificate(certificates, transform)
