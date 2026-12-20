import { Schema } from 'effect';

const FindingFields = {
	refs: Schema.Array(Schema.String),
	nets: Schema.Array(Schema.String),
	issue: Schema.String,
	evidence: Schema.String
};

const Finding = Schema.Union([
	Schema.Struct({
		area: Schema.Literals(['layout', 'routing']),
		severity: Schema.Literals(['minor', 'major', 'fatal']),
		...FindingFields
	}),
	Schema.Struct({
		area: Schema.Literal('other'),
		severity: Schema.Literal('fatal'),
		...FindingFields
	})
]);

export const Review = Schema.Array(Finding);

export type Review = typeof Review.Type;

export const ReviewJson = Schema.fromJsonString(Review);
