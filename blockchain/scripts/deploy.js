import { rpcUrl } from "../../registry-config.mjs";
import { readFile } from "node:fs/promises";
import { ContractFactory, JsonRpcProvider } from "ethers";

// Hardhat ne compile karte waqt ye file banayi thi.
const artifactPath = new URL(
  "../artifacts/contracts/CertificateRegistry.sol/CertificateRegistry.json",
  import.meta.url,
);
const artifact = JSON.parse(await readFile(artifactPath, "utf8"));

// Local node ka pehla test account contract deploy karega.
const provider = new JsonRpcProvider(rpcUrl);
const signer = await provider.getSigner(0);

const factory = new ContractFactory(artifact.abi, artifact.bytecode, signer);
const registry = await factory.deploy();
await registry.waitForDeployment();

console.log("Registry address:", await registry.getAddress());
console.log("Issuer address:", await registry.issuer());
