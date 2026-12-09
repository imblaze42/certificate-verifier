import { Contract, JsonRpcProvider } from 'ethers';
import { isLocalHostname, registryAddress, rpcUrl } from './registry-config.mjs';

const local = isLocalHostname(location.hostname);
const registry = local
  ? new Contract(registryAddress, ['function statusOf(bytes32) view returns (uint8)'], new JsonRpcProvider(rpcUrl))
  : null;

export async function readCertificateStatus(hash, issuer) {
  if (registry) return registry.statusOf(hash);

  const params = new URLSearchParams({ hash });
  if (issuer) params.set('issuer', issuer);
  const response = await fetch('/api/registry-status?' + params);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Registry unavailable.');
  return BigInt(data.status);
}
