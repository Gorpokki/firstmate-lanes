// The model admission diagnostic lives in the Keys box on the board, with a small dot on each Keys control; /simulation shows it collapsed.
const WARNING_NOTE = "Model admission warnings are in the Keys box";
export function WarnDot({ warnings }: { warnings: string[] }) {
	return warnings.length > 0 ? (
		<i
			className="warndot"
			role="img"
			aria-label={WARNING_NOTE}
			title={WARNING_NOTE}
		/>
	) : null;
}
export function AdmissionWarnings({ warnings }: { warnings: string[] }) {
	return warnings.length > 0 ? (
		<div className="warns" role="status">
			<span className="lab">Model admission warnings</span>
			{warnings.map((w) => (
				<p key={w}>{w}</p>
			))}
		</div>
	) : null;
}
export function SimulationWarnings({ warnings }: { warnings: string[] }) {
	return warnings.length > 0 ? (
		<details>
			<summary>Model admission warnings</summary>
			{warnings.map((w) => (
				<p key={w}>{w}</p>
			))}
		</details>
	) : null;
}
