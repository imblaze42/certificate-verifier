import { GET as handle } from '../server/hosted-certificates.mjs';
export function GET(request) {
  return handle(request);
}
