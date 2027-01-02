import { existsSync } from 'node:fs';
import { RUNS } from '@pcbbench/bench/runs';

// The registry also includes planned runs.
export const gradedRuns = RUNS.filter((run) => existsSync(`../runs/${run.id}`));
