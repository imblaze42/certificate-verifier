import { BrowserProvider, getAddress, hexlify, toUtf8Bytes, TypedDataEncoder } from "ethers";
import {
  hostedChainId, hostedChainName, hostedRpcUrl, isLocalHostname,
  localChainHex, localChainName, rpcUrl,
} from "./registry-config.mjs";
import { issuerDomain } from "./issuer-signing.mjs";

export async function requestDemoAccount() {
  const wallet = window.ethereum?.providers?.find((entry) => entry.isMetaMask) ?? window.ethereum;
  const local = isLocalHostname(window.location.hostname);
  const chainHex = local ? localChainHex : "0x" + hostedChainId.toString(16);
  const chainName = local ? localChainName : hostedChainName;
  const chainRpc = local ? rpcUrl : hostedRpcUrl;
  if (!wallet) throw new Error("Open this page with MetaMask enabled.");

  const chainId = await wallet.request({ method: "eth_chainId" });
  if (chainId !== chainHex) {
    const network = { chainId: chainHex };
    const switchChain = () => wallet.request({ method: "wallet_switchEthereumChain", params: [network] });
    try {
      await switchChain();
    } catch (error) {
      if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error;
      await wallet.request({
        method: "wallet_addEthereumChain",
        params: [{
          ...network,
          chainName,
          rpcUrls: [chainRpc],
          nativeCurrency: { name: "Test Ether", symbol: "ETH", decimals: 18 },
        }],
      });
      if ((await wallet.request({ method: "eth_chainId" })) !== chainHex) {
        await switchChain();
      }
    }
  }

  const accounts = await wallet.request({ method: "eth_requestAccounts" });
  if (!accounts?.length) throw new Error("Unlock MetaMask and select the demo issuer account.");
  if ((await wallet.request({ method: "eth_chainId" })) !== chainHex) {
    throw new Error("Switch MetaMask to " + chainName + " and try again.");
  }
  return { wallet, account: getAddress(accounts[0]) };
}

export async function connectDemoWallet() {
  const { wallet } = await requestDemoAccount();
  return new BrowserProvider(wallet);
}

export async function signDemoMessage({ wallet, account }, message) {
  const signature = await wallet.request({
    method: "personal_sign",
    params: [hexlify(toUtf8Bytes(message)), account.toLowerCase()],
  });
  if (!/^0x[0-9a-f]{130}$/i.test(signature ?? "")) {
    throw new Error("MetaMask did not return a valid signature. Try again.");
  }
  return signature;
}

export async function signHostedIssuerRequest({ wallet, account }, types, values) {
  if (values?.site !== window.location.origin) throw new Error("Signature request is for a different site.");
  const payload = TypedDataEncoder.getPayload(issuerDomain, types, values);
  const signature = await wallet.request({
    method: "eth_signTypedData_v4",
    params: [account.toLowerCase(), JSON.stringify(payload)],
  });
  if (!/^0x[0-9a-f]{130}$/i.test(signature ?? "")) {
    throw new Error("MetaMask did not return a valid signature.");
  }
  return signature;
}

export function describeWalletError(error, fallback = "Check MetaMask and try again.") {
  const errors = [error?.data?.originalError, error?.error?.data?.originalError,
    error?.error, error?.info?.error?.data?.originalError, error?.info?.error, error];
  if (errors.some((entry) => entry?.code === 4001 || entry?.code === "ACTION_REJECTED")) {
    return "MetaMask request cancelled.";
  }
  if (errors.some((entry) => entry?.code === -32002)) {
    return "Open MetaMask and respond to the pending request.";
  }
  if (errors.some((entry) => entry?.code === 4100 || /has not been authorized by the user/i.test(entry?.message ?? ""))) {
    return "MetaMask has not authorized this request. Check the site’s account and network permissions.";
  }
  for (const entry of errors) {
    const message = entry?.shortMessage || entry?.message;
    if (message && !/^(could not coalesce error|internal json-rpc error)\b/i.test(message)) {
      return message;
    }
  }
  return fallback;
}
