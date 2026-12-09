import { GET as handle } from '../server/hosted-registry-status.mjs';
export function GET(request) {
  return handle(request);
}
