import { Interface } from 'ethers';
import { hostedRegistryAddress as registry, hostedRegistryFirstBlock, hostedRpcUrl as rpc, openRegistryAddress, openRegistryFirstBlock } from '../registry-config.mjs';

const legacyAbi = new Interface([
  'function statusOf(bytes32) view returns (uint8)',
  'event CertificateIssued(bytes32 indexed certificateHash)',
]);
const openAbi = new Interface([
  'function statusOf(address,bytes32) view returns (uint8)',
  'event CertificateIssued(address indexed issuer, bytes32 indexed certificateHash)',
]);

async function callRpc(method, params, signal) {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error('Sepolia RPC request failed.');
  const payload = await response.json();
  if (payload.error || payload.result == null) throw new Error('Sepolia RPC returned an error.');
  return payload.result;
}

async function getStatus(hash, issuer, signal) {
  const abi = issuer ? openAbi : legacyAbi;
  const args = issuer ? [issuer, hash] : [hash];
  const result = await callRpc('eth_call', [{
    to: issuer ? openRegistryAddress : registry,
    data: abi.encodeFunctionData('statusOf', args),
  }, 'latest'], signal);
  const [value] = abi.decodeFunctionResult('statusOf', result);
  const status = Number(value);
  if (![0, 1, 2].includes(status)) throw new Error('Invalid registry status.');
  return status;
}

async function findIssuances(hash, signal, { legacy = false, issuer = null } = {}) {
  const abi = legacy ? legacyAbi : openAbi;
  return callRpc('eth_getLogs', [{
    address: legacy ? registry : openRegistryAddress,
    fromBlock: '0x' + (legacy ? hostedRegistryFirstBlock : openRegistryFirstBlock).toString(16),
    toBlock: 'latest',
    topics: abi.encodeFilterTopics('CertificateIssued', legacy ? [hash] : [issuer, hash]),
  }], signal);
}

async function findTransaction(hash, options) {
  try {
    const [log] = await findIssuances(hash, AbortSignal.timeout(4000), options);
    return log?.transactionHash ?? null;
  } catch {
    return null;
  }
}

export async function GET(request) {
  const headers = { 'Cache-Control': 'no-store' };
  const params = new URL(request.url).searchParams;
  const hash = params.get('hash');
  const issuer = params.get('issuer')?.toLowerCase();
  if (!/^0x[a-f0-9]{64}$/i.test(hash ?? '')) {
    return Response.json({ error: 'Invalid SHA-256 hash.' }, { status: 400, headers });
  }
  if (issuer && (!openRegistryAddress || !/^0x[a-f0-9]{40}$/.test(issuer))) {
    return Response.json({ error: 'Invalid or unavailable issuer workspace.' }, { status: 400, headers });
  }

  try {
    const signal = AbortSignal.timeout(8000);
    const lookup = params.get('lookup');
    if (issuer || lookup !== 'all') {
      const status = await getStatus(hash, issuer, signal);
      if (lookup === 'issuance' && status !== 0) {
        const issuanceTx = await findTransaction(hash, { legacy: !issuer, issuer });
        return Response.json({ status, issuanceTx }, { headers });
      }
      return Response.json({ status }, { headers });
    }

    const [original, logs] = await Promise.all([
      getStatus(hash, undefined, signal),
      openRegistryAddress ? findIssuances(hash, signal) : [],
    ]);
    const issuances = new Map();
    for (const log of logs) {
      const { issuer } = openAbi.decodeEventLog('CertificateIssued', log.data, log.topics);
      issuances.set(issuer, log.transactionHash);
    }
    if (issuances.size > 20) {
      return Response.json({ needsIssuer: true }, { headers });
    }
    const [matches, legacyTx] = await Promise.all([
      Promise.all(Array.from(issuances, async ([address, issuanceTx]) => ({
        issuer: address,
        status: await getStatus(hash, address, signal),
        issuanceTx,
      }))),
      original !== 0 ? findTransaction(hash, { legacy: true }) : null,
    ]);
    if (original !== 0) matches.unshift({ issuer: null, status: original, issuanceTx: legacyTx });
    return Response.json({ matches: matches.filter(match => match.status !== 0) }, { headers });
  } catch (error) {
    console.error('Sepolia status lookup failed:', error.code ?? error.name);
    return Response.json({ error: 'Sepolia registry unavailable.' }, { status: 503, headers });
  }
}
