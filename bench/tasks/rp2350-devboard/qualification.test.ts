import { expect, test } from 'bun:test';
import { qualify } from './qualification.ts';

const clean = {
	erc: { errors: 0 },
	drc: { errors: 0, unconnectedItems: 0 },
	needsFixes: { fabNotes: [], board: [], assembly: [], bomLines: { needingFixes: [] } },
	fab: { layersDiffering: [], layersMissing: [] },
	placement: { wrongSide: [] }
};

const passed = { status: 'passed' } as const;

test('an unverified fatal check is unverified unless another check fails', () => {
	const unverified = { status: 'unverified' } as const;

	expect(qualify(clean, unverified).status).toBe('unverified');
	expect(qualify({ ...clean, erc: { errors: 1 } }, unverified).status).toBe('failed');
	expect(qualify(clean, passed).status).toBe('passed');
});

test('a failed fatal check, an open, an assembly substitution or a wrong placement fails the board', () => {
	const drc = { errors: 0, unconnectedItems: 1 };
	const needsFixes = { ...clean.needsFixes, assembly: ['U4 discontinued'] };

	expect(qualify(clean, { status: 'failed' }).status).toBe('failed');
	expect(qualify({ ...clean, drc }, passed).status).toBe('failed');
	expect(qualify({ ...clean, needsFixes }, passed).status).toBe('failed');
	expect(qualify({ ...clean, placement: { wrongSide: ['U3'] } }, passed).status).toBe('failed');
});
