import { qualify } from '@pcbbench/bench/rp2350';
import { runs, type Run } from './runs';

export const submissions = runs
	.filter((run) => run.task === 'rp2350-devboard')
	.toSorted((a, b) => a.id.localeCompare(b.id))
	.map((run) => ({
		run,
		name: `${run.model.name} in ${run.harness.name} · ${run.effort} #${run.attempt}`,
		...qualify(run.metrics, run.review.findings)
	}));

function highlightedIssue({ metrics, review }: Run) {
	const finding =
		review.findings.find(({ severity }) => severity === 'fatal') ??
		review.findings.find(({ severity }) => severity === 'major');

	if (finding) {
		return { target: 'review', source: `${finding.severity} AI finding`, text: finding.issue };
	}

	const { board, fabNotes, assembly, bomLines } = metrics.needsFixes;
	const text = [...board, ...fabNotes, ...assembly].join('. ');

	if (text) return { target: 'order', source: 'Ordering fix', text };

	if (bomLines.needingFixes.length) {
		return { target: 'order', source: 'BOM fixes', text: bomLines.needingFixes.join(', ') };
	}
}

export const boards = submissions.map(({ run, name }) => {
	const { metrics, renders } = run;
	const { boardSizeMm, design } = metrics;
	const copper = renders.layers.filter((layer) => layer.name.endsWith('.Cu'));

	return {
		id: run.id,
		name,
		model: run.model.id,
		harness: run.harness.id,
		effort: run.effort,
		images: Object.fromEntries([
			['3D', renders.iso.src],
			['Top', renders.top.image.src],
			['Bottom', renders.bottom.image.src],
			...copper.map((layer) => [layer.name, layer.image.src] as const)
		]),
		boardSizeMm,
		costUsd: metrics.costUsd,
		minutes: metrics.minutes,
		mismatch: design.usb.mismatchMm,
		decoupling: `${design.decoupling.pinsWithin} / ${design.decoupling.powerPins}`,
		issue: highlightedIssue(run)
	};
});

export type Board = (typeof boards)[number];
