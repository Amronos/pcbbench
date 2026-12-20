import { expect, test } from 'bun:test';
import { compareReviews } from './repair.ts';

const issue = {
	area: 'layout',
	severity: 'fatal',
	issue: 'Blocked socket',
	evidence: 'Card hits R1',
	refs: ['J1'],
	nets: []
} as const;

const record = { minutes: 60, costUsd: 25, decisions: [] };

test('review omissions stay unverified and unmatched findings remain visible', () => {
	expect(compareReviews([issue], [{ ...issue, issue: 'Reversed clamp' }], record)).toMatchObject({
		status: 'within-budget',
		baseline: [{ status: 'unverified' }],
		unmatchedAfter: [{ after: 1 }]
	});
});

test('check the budget independently of the repair and reject stale finding references', () => {
	const fix = {
		before: 1,
		status: 'verified-fix',
		evidence: 'Card sweep clears R1 by 3 mm'
	} as const;

	expect(compareReviews([issue], [], { ...record, minutes: 61, decisions: [fix] })).toMatchObject({
		status: 'over-budget',
		baseline: [{ status: 'verified-fix' }]
	});
	expect(compareReviews([issue], [], { ...record, decisions: [fix, fix] }).status).toBe('invalid');
	expect(
		compareReviews([issue], [], {
			...record,
			decisions: [{ ...fix, status: 'persists', after: 1 }]
		}).status
	).toBe('invalid');
});
