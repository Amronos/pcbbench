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

test('an incomplete circuit check is unverified unless another check fails', () => {
	const partial = { ...clean, gates: {} };
	expect(qualify(partial).status).toBe('unverified');
	expect(qualify({ ...partial, erc: { errors: 1 } }).status).toBe('failed');
	expect(qualify({ ...clean, features: {} }).status).toBe('unverified');
	expect(qualify(clean).status).toBe('passed');
});

test('an open or assembly substitution fails an otherwise clean board', () => {
	const drc = { errors: 0, unconnectedItems: 1 };
	const needsFixes = { ...clean.needsFixes, assembly: ['U4 discontinued'] };

	expect(qualify({ ...clean, drc }).status).toBe('failed');
	expect(qualify({ ...clean, needsFixes }).status).toBe('failed');
});
