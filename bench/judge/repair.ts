import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, Schema } from 'effect';
import { Argument, Command } from 'effect/cli';
import { Review } from './review.ts';

const Index = Schema.Int.check(Schema.isGreaterThan(0));
const Amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const Evidence = Schema.String.check(Schema.isPattern(/\S/));

const Adjudication = Schema.Struct({
	minutes: Amount,
	costUsd: Amount,
	decisions: Schema.Array(
		Schema.Union([
			Schema.Struct({ before: Index, status: Schema.Literal('verified-fix'), evidence: Evidence }),
			Schema.Struct({
				before: Index,
				status: Schema.Literal('persists'),
				after: Index,
				evidence: Evidence
			})
		])
	)
});

export function compareReviews(before: Review, after: Review, record: typeof Adjudication.Type) {
	const decisions = new Map(record.decisions.map((item) => [item.before, item]));

	const matched = new Set(
		record.decisions.flatMap((item) => (item.status === 'persists' ? [item.after] : []))
	);

	if (
		decisions.size !== record.decisions.length ||
		[...decisions.keys()].some((n) => n > before.length) ||
		[...matched].some((n) => n > after.length)
	) {
		return {
			status: 'invalid',
			reason: 'Duplicate baseline decision or missing review finding'
		} as const;
	}

	return {
		status: record.minutes > 60 || record.costUsd > 25 ? 'over-budget' : 'within-budget',
		minutes: record.minutes,
		costUsd: record.costUsd,
		baseline: before.map((finding, i) => ({
			finding,
			...(decisions.get(i + 1) ?? { before: i + 1, status: 'unverified' })
		})),
		unmatchedAfter: after.flatMap((finding, i) =>
			matched.has(i + 1) ? [] : [{ after: i + 1, finding }]
		)
	} as const;
}

if (import.meta.main)
	Command.make(
		'compare-repairs',
		{
			before: Argument.FileSchema('before', Review, { format: 'json' }),
			after: Argument.FileSchema('after', Review, { format: 'json' }),
			record: Argument.FileSchema('record', Adjudication, { format: 'json' })
		},
		Effect.fn(function* ({ before, after, record }) {
			const result = compareReviews(before, after, record);

			yield* Console.log(JSON.stringify(result, null, 2));

			if (result.status !== 'within-budget') process.exitCode = 1;
		})
	).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
