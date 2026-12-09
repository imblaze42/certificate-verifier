import { issuerEndpoint, manageStudents } from '../../server/hosted-issuer.mjs';
const handle = issuerEndpoint(manageStudents, 4096);

export function POST(request) {
  return handle(request);
}
