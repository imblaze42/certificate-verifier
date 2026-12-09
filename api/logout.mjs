import { POST as handle } from '../server/hosted-logout.mjs';
export function POST(request) {
  return handle(request);
}
