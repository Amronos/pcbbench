import { qualify } from '@pcbbench/bench/rp2350';
import { runs, type RpRun } from './runs';

export const submissions = runs
	.filter((run) => run.task === 'rp2350-devboard')
	.map((run) => ({
		run,
		name: `${run.model.name} in ${run.harness.name} · ${run.effort} #${run.attempt}`,
		...qualify(run.metrics, run.grade)
	}));

function highlightedIssue({ board, fabNotes, assembly, bomLines }: RpRun['metrics']['needsFixes']) {
	const text = [...board, ...fabNotes, ...assembly].join('. ');

	if (text) return { source: 'Ordering fix', text };

	if (bomLines.needingFixes.length) {
		return { source: 'BOM fixes', text: bomLines.needingFixes.join(', ') };
	}
}

export const boards = submissions.map(({ run, name }) => {
	const { metrics, renders } = run;
	const { boardSizeMm, design } = metrics;
	const copper = renders.layers.filter((layer) => layer.name.endsWith('.Cu'));

	return {
		id: run.id,
		name,
		score: run.grade.score,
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
		issue: highlightedIssue(metrics.needsFixes)
	};
});

export type Board = (typeof boards)[number];
