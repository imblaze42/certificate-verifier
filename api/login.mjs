import { POST as handle } from '../server/hosted-login.mjs';
export function POST(request) {
  return handle(request);
}
