import { hostedChainId, hostedRegistryAddress, openRegistryAddress } from './registry-config.mjs';

export const issuerDomain = {
  name: 'Certificate Verifier',
  version: '1',
  chainId: Number(hostedChainId),
  verifyingContract: openRegistryAddress || hostedRegistryAddress,
};

export const studentRequestTypes = {
  StudentRequest: [
    { name: 'site', type: 'string' },
    { name: 'action', type: 'string' },
    { name: 'studentRoll', type: 'string' },
    { name: 'studentName', type: 'string' },
    { name: 'challenge', type: 'bytes32' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};

export const certificateUploadTypes = {
  CertificateUpload: [
    { name: 'site', type: 'string' },
    { name: 'studentRoll', type: 'string' },
    { name: 'fileName', type: 'string' },
    { name: 'pdfHash', type: 'bytes32' },
    { name: 'issueTransaction', type: 'bytes32' },
    { name: 'expiresAt', type: 'uint64' },
  ],
};
