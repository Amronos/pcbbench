import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Option, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { type Review, ReviewJson } from './review.ts';

const defects = {
	'tvs-polarity': (issue: string) =>
		/\b(tvs|diode|smf5\.0a|usblc6|clamp|vbus)\b/i.test(issue) &&
		/backwards?|reversed|swapped|forward[- ]bias|cathode (?:on|to|at) (?:ground|gnd)/i.test(issue),
	'sd-access': (issue: string) =>
		/card|micro[- ]?sd|socket/i.test(issue) &&
		/inward|faces into|block|obstruct|cannot (?:be )?insert|inaccessible/i.test(issue)
};

type Case = {
	run: string;
	ref: string;
	defect: keyof typeof defects;
	present: boolean;
};

const cases: readonly Case[] = [
	{ run: 'backplane--gpt-6.1-sol', ref: 'D1', defect: 'tvs-polarity', present: true },
	{ run: 'codex-desktop--gpt-6.1-sol', ref: 'J3', defect: 'sd-access', present: true },
	{ run: 'sprocket--opus-5.5', ref: 'U4', defect: 'tvs-polarity', present: false },
	{ run: 'sprocket--opus-5.5', ref: 'J3', defect: 'sd-access', present: false }
];

function evaluate(example: Case, review: Review) {
	const matches = review.filter(
		(finding) => finding.refs.includes(example.ref) && defects[example.defect](finding.issue)
	);

	const detected = matches.some((finding) => finding.severity === 'fatal');
	const positive = detected ? 'hit' : 'miss';
	const negative = detected ? 'falsePositive' : 'trueNegative';

	return { ...example, outcome: example.present ? positive : negative, matches };
}

const runs = [...new Set(cases.map((example) => example.run))];

export function calibrate(reviews: Readonly<Record<string, Review>>) {
	const results = cases.map((example) => evaluate(example, reviews[example.run]));
	const count = (outcome: string) => results.filter((result) => result.outcome === outcome).length;

	const unmatchedFatals = runs.flatMap((run) => {
		const matches = results
			.filter((result) => result.run === run)
			.flatMap((result) => result.matches);

		return reviews[run]
			.filter((finding) => finding.severity === 'fatal' && !matches.includes(finding))
			.map((finding) => ({ run, finding }));
	});

	return {
		hits: count('hit'),
		misses: count('miss'),
		falsePositives: count('falsePositive'),
		trueNegatives: count('trueNegative'),
		results,
		unmatchedFatals
	};
}

if (import.meta.main)
	Command.make(
		'calibrate',
		{ reviews: Flag.String('reviews').pipe(Flag.optional) },
		Effect.fn(function* ({ reviews }) {
			const fs = yield* FileSystem.FileSystem;
			const inputs: Record<string, Review> = {};

			for (const run of runs) {
				const path = Option.isSome(reviews)
					? `${reviews.value}/${run}.json`
					: `${import.meta.dir}/../../runs/rp2350-devboard/${run}/review/opus-5.5.json`;

				inputs[run] = yield* Schema.decodeEffect(ReviewJson)(yield* fs.readFileString(path));
			}

			const source = Option.getOrElse(reviews, () => 'opus-5.5 archive (label-source replay)');

			yield* Console.log(JSON.stringify({ source, ...calibrate(inputs) }, null, 2));
		})
	).pipe(Command.run({ version: '0.0.0' }), Effect.provide(BunServices.layer), BunRuntime.runMain);
