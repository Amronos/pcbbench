import { outcomes } from '../data/outcomes';

export function GET() {
	return Response.json(outcomes);
}
