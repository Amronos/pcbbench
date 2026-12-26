import { existsSync } from 'node:fs';
import { RUNS } from '@pcbbench/bench/runs';

// The registry includes planned runs. Only RP2350 has a site rubric.
export const gradedRuns = RUNS.filter(
	(run) => run.task === 'rp2350-devboard' && existsSync(`../runs/${run.id}`)
);
