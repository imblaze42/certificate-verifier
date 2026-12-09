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
    "function revoke(bytes32 certificateHash)",
    "function statusOf(bytes32 certificateHash) view returns (uint8)",
  ],
  issuer,
);

const status = await registry.statusOf(hash);

if (status === 1n) {
  const transaction = await registry.revoke(hash);
  await transaction.wait();
  console.log("Revoked. Transaction:", transaction.hash);
} else if (status === 2n) {
  console.log("This demo certificate is already revoked.");
} else {
  console.log(
    "This PDF is unregistered. Issue this PDF first.",
  );
}
