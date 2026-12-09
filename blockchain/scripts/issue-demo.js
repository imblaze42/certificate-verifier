import { registryAddress, rpcUrl } from "../../registry-config.mjs";
import { readFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, sha256 } from "ethers";

const file = process.argv[2];
if (!file) throw new Error("Pass the PDF path as the first argument.");
const pdf = await readFile(file);
const hash = sha256(pdf);

const provider = new JsonRpcProvider(rpcUrl);
const issuer = await provider.getSigner(0);
const registry = new Contract(
  registryAddress,
  [
    "function issue(bytes32 certificateHash)",
    "function statusOf(bytes32 certificateHash) view returns (uint8)",
  ],
  issuer,
);

if ((await registry.statusOf(hash)) === 0n) {
  const transaction = await registry.issue(hash);
  await transaction.wait();
  console.log("Issued. Transaction:", transaction.hash);
} else {
  console.log("This PDF already has a registry record.");
}
