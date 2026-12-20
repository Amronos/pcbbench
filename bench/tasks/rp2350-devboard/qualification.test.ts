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
	expect(qualify(partial, []).status).toBe('unknown');
	expect(qualify(partial, [{ severity: 'fatal' }]).status).toBe('blocked');
	expect(qualify({ ...clean, features: {} }, []).status).toBe('unknown');
});

test('review severity matters even with no ordering fixes', () => {
	expect(qualify(clean, undefined)).toMatchObject({
		status: 'unknown',
		checks: { review: 'unknown' }
	});
	expect(qualify(clean, []).status).toBe('pass');
	expect(qualify(clean, [{ severity: 'minor' }]).status).toBe('pass');
	expect(qualify(clean, [{ severity: 'major' }]).status).toBe('blocked');
});

test('an open or assembly substitution independently blocks a clean review', () => {
	const drc = { errors: 0, unconnectedItems: 1 };
	const needsFixes = { ...clean.needsFixes, assembly: ['U4 discontinued'] };

	expect(qualify({ ...clean, drc }, []).status).toBe('blocked');
	expect(qualify({ ...clean, needsFixes }, []).status).toBe('blocked');
});
