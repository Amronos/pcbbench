import { expect, test } from 'bun:test';
import { FEATURE_LABELS, GATE_LABELS, qualify } from './qualification.ts';

const clean = {
	features: Object.fromEntries(
		[...FEATURE_LABELS.keys()].map((name) => [name, { status: 'found' }])
	),
	gates: Object.fromEntries([...GATE_LABELS.keys()].map((name) => [name, { pass: true }])),
	erc: { errors: 0 },
	drc: { errors: 0, unconnectedItems: 0 },
	needsFixes: { fabNotes: [], board: [], assembly: [], bomLines: { needingFixes: [] } }
};

test('an incomplete circuit check is unknown unless another check blocks the board', () => {
	const partial = { ...clean, gates: {} };
	expect(qualify(partial).status).toBe('unknown');
	expect(qualify({ ...partial, erc: { errors: 1 } }).status).toBe('blocked');
	expect(qualify({ ...clean, features: {} }).status).toBe('unknown');
	expect(qualify(clean).status).toBe('pass');
});

test('an open or assembly substitution blocks an otherwise clean board', () => {
	const drc = { errors: 0, unconnectedItems: 1 };
	const needsFixes = { ...clean.needsFixes, assembly: ['U4 discontinued'] };

	expect(qualify({ ...clean, drc }).status).toBe('blocked');
	expect(qualify({ ...clean, needsFixes }).status).toBe('blocked');
});
