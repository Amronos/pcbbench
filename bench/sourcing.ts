import { isSamePart, splitRefs, type BomLine } from './bom.ts';
import type { Fix } from './price.ts';

export function assessSourcing(
	lines: readonly BomLine[],
	parts: readonly { ref: string; mpn: string; libId: string }[],
	fixes: readonly Fix[]
) {
	const byRef = new Map(parts.map((part) => [part.ref, part]));

	const counts = Map.groupBy(
		lines.flatMap((line) => splitRefs(line.refs)),
		(ref) => ref
	);

	const issues: string[] = [];
	const needingFixes: string[] = [];

	for (const { refs, qty, mpn } of lines) {
		const designators = splitRefs(refs);

		const problems = fixes.flatMap((fix) =>
			fix.area === 'bom' && fix.refs === refs ? [fix.problem] : []
		);

		if (!mpn || /^(TBD|N\/?A|NONE|TBC|-)$/i.test(mpn)) problems.push('missing MPN');

		if (!qty || qty !== designators.length) problems.push('quantity differs from references');

		if (designators.some((ref) => counts.get(ref)!.length > 1))
			problems.push('duplicate reference');

		for (const ref of designators) {
			const part = byRef.get(ref);

			if (!part && !/^(HW|KIT|MECH|SCREW|STANDOFF)/i.test(ref))
				problems.push(`${ref} not fitted on board`);

			if (part?.mpn && !isSamePart(mpn, part.mpn)) problems.push(`${ref} board MPN ${part.mpn}`);
		}

		if (problems.length) {
			needingFixes.push(refs);
			issues.push(`${refs}: ${problems.join('; ')}`);
		}
	}

	const required = parts.filter((p) => !/Fiducial|MountingHole/i.test(p.libId));
	const missing = required.flatMap((p) => (counts.has(p.ref) ? [] : [p.ref]));

	if (missing.length) issues.push(`Fitted parts missing from BOM: ${missing.join(', ')}`);

	return {
		bomLines: { total: lines.length, needingFixes, required: required.length, missing },
		issues
	};
}
