import { expect, test } from 'bun:test';
import { calibrate } from './calibrate.ts';
import type { Review } from './review.ts';

const blocked: Review[number] = {
	area: 'layout',
	severity: 'fatal',
	refs: ['J3'],
	nets: [],
	issue: 'The socket faces inward and blocks card insertion.',
	evidence: 'Synthetic test finding'
};

test('counts cases, not findings, and separates unrelated fatals from false alarms', () => {
	const unrelated = { ...blocked, issue: 'The socket shorts the supply.' };

	const report = calibrate({
		'backplane--gpt-6.1-sol': [],
		'codex-desktop--gpt-6.1-sol': [unrelated, { ...blocked, severity: 'major' }],
		'sprocket--opus-5.5': [blocked, blocked]
	});

	expect(report).toMatchObject({ hits: 0, misses: 2, falsePositives: 1, trueNegatives: 1 });
	expect(report.unmatchedFatals).toEqual([
		{ run: 'codex-desktop--gpt-6.1-sol', finding: unrelated }
	]);
});

test('checks both polarity and the affected reference', () => {
	const reversed = { ...blocked, refs: ['D1'], issue: 'Reversed TVS on VBUS.' };

	const report = calibrate({
		'backplane--gpt-6.1-sol': [reversed],
		'codex-desktop--gpt-6.1-sol': [blocked],
		'sprocket--opus-5.5': [reversed, { ...reversed, refs: ['U4'] }]
	});

	expect(report).toMatchObject({ hits: 2, misses: 0, falsePositives: 1, trueNegatives: 1 });
	expect(report.unmatchedFatals).toEqual([{ run: 'sprocket--opus-5.5', finding: reversed }]);
});
