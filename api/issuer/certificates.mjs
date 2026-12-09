import { issuerEndpoint, storeCertificate } from '../../server/hosted-issuer.mjs';
const handle = issuerEndpoint(storeCertificate, 4200000);

export function POST(request) {
  return handle(request);
}
