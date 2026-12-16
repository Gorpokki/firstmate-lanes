import { createContext, useContext } from "react";

// The model admission diagnostic lives in the Keys box only; a small dot on each Keys control says it is there.
export const Warnings = createContext<string[]>([]);
export const WARNING_NOTE = "Model admission warnings are in the Keys box";
export function WarnDot() {
	return useContext(Warnings).length > 0 ? (
		<i
			className="warndot"
			role="img"
			aria-label={WARNING_NOTE}
			title={WARNING_NOTE}
		/>
	) : null;
}
export function AdmissionWarnings() {
	const warnings = useContext(Warnings);
	return warnings.length > 0 ? (
		<div className="warns" role="status">
			<span className="lab">Model admission warnings</span>
			{warnings.map((w) => (
				<p key={w}>{w}</p>
			))}
		</div>
	) : null;
}
