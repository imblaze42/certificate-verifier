import { GET as handle } from '../server/hosted-certificate-pdf.mjs';
export function GET(request) {
  return handle(request);
}
