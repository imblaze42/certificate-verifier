import { databasePath } from "./db-path.mjs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Contract, JsonRpcProvider, id, sha256, verifyMessage } from "ethers";

import { localChainId, registryAddress, rpcUrl } from "../registry-config.mjs";
const issuedTopic = id("CertificateIssued(bytes32)");
const maxPdfBytes = 10 * 1024 * 1024;

export async function saveIssuedCertificate(input) {
  const { roll, fileName, transactionHash, pdfBase64, signature } = input;

  if (
    typeof roll !== "string" ||
    !roll ||
    roll.length > 30 ||
    roll !== roll.trim().toUpperCase() ||
    typeof fileName !== "string" ||
    !fileName ||
    fileName.length > 255 ||
    /[/\\\x00-\x1f]/.test(fileName) ||
    !/^0x[0-9a-f]{64}$/.test(transactionHash) ||
    typeof pdfBase64 !== "string" ||
    pdfBase64.length > Math.ceil(maxPdfBytes / 3) * 4 ||
    !/^0x[0-9a-f]{130}$/i.test(signature)
  ) {
    throw new Error("Invalid certificate upload.");
  }

  const pdf = Buffer.from(pdfBase64, "base64");
  if (
    pdf.length > maxPdfBytes ||
    pdf.toString("base64") !== pdfBase64 ||
    !pdf.subarray(0, 1024).includes(Buffer.from("%PDF-"))
  ) {
    throw new Error("Choose a valid PDF up to 10 MB.");
  }

  const hash = sha256(pdf);
  const message = [
    "Certificate Verifier: save issued PDF",
    "Chain: " + localChainId,
    `Registry: ${registryAddress}`,
    `Details: ${JSON.stringify([roll, fileName, hash, transactionHash])}`,
  ].join("\n");
  const signer = verifyMessage(message, signature).toLowerCase();

  const provider = new JsonRpcProvider(rpcUrl);
  let db;

  try {
    const registry = new Contract(
      registryAddress,
      ["function issuer() view returns (address)"],
      provider,
    );
    const [network, issuer, receipt] = await Promise.all([
      provider.getNetwork(),
      registry.issuer(),
      provider.getTransactionReceipt(transactionHash),
    ]);

    if (network.chainId !== localChainId || signer !== issuer.toLowerCase()) {
      throw new Error("The certificate must be signed by the demo issuer.");
    }

    const issued = receipt?.logs.some(
      (log) =>
        log.address.toLowerCase() === registryAddress.toLowerCase() &&
        log.topics[0] === issuedTopic &&
        log.topics[1] === hash,
    );

    if (
      receipt?.status !== 1 ||
      receipt.from.toLowerCase() !== signer ||
      !issued
    ) {
      throw new Error("No confirmed issue transaction matches this PDF.");
    }

    db = new DatabaseSync(
      databasePath,
    );
    if (
      !db.prepare("SELECT roll FROM student_accounts WHERE roll = ?").get(roll)
    ) {
      throw new Error(`No login account found for roll ${roll}.`);
    }

    db.prepare(
      `
      INSERT INTO student_certificates (hash, roll, file_name, pdf)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(hash) DO NOTHING
    `,
    ).run(hash, roll, fileName, pdf);

    const saved = db
      .prepare("SELECT roll FROM student_certificates WHERE hash = ?")
      .get(hash);

    if (saved.roll !== roll) {
      throw new Error("This PDF already belongs to a different student.");
    }

    return { hash, roll };
  } finally {
    db?.close();
    provider.destroy();
  }
}
