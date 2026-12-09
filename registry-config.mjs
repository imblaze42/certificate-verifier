export const registryAddress = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
import { loopbackHost } from "./app-config.mjs";

export const rpcPort = 8546;
export const rpcUrl = "http://" + loopbackHost + ":" + rpcPort;
export const localChainId = 31338n;
export const localChainHex = "0x" + localChainId.toString(16);
export const localChainName = "Certificate Verifier Demo";

export const hostedChainId = 11155111n;
export const hostedChainName = "Sepolia";
export const hostedRegistryAddress = "0xC18Ae5B98bD22FAC3422ccf682BF586665295833";
export const hostedRpcUrl = "https://ethereum-sepolia.publicnode.com";
export const hostedRegistryFirstBlock = 12285000;
export const openRegistryAddress = "0x9eB75480B2804f660184bf0228cFAb9Ed05a2bFe";
export const openRegistryFirstBlock = 12288041;
export const hostedPdfLimit = 3 * 1024 * 1024;

export function isLocalHostname(hostname) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}
