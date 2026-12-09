import { GET as handle } from '../server/hosted-session.mjs';
export function GET(request) {
  return handle(request);
}
