import { localChainId, registryAddress, rpcUrl } from "../registry-config.mjs";
import { databasePath } from "./db-path.mjs";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Contract, JsonRpcProvider, sha256 } from "ethers";

const roll = (process.argv[2] ?? "").trim().toUpperCase();
const pdfPath = process.argv[3];

if (!roll || !pdfPath) {
  console.error('Usage: node server/import-certificate.mjs 101 "path-to.pdf"');
  process.exit(1);
}

const provider = new JsonRpcProvider(rpcUrl);
let db;

try {
  const pdf = readFileSync(pdfPath);
  if (!pdf.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
    throw new Error("Choose a valid PDF file.");
  }

  const hash = sha256(pdf);
  const registry = new Contract(
    registryAddress,
    ["function statusOf(bytes32) view returns (uint8)"],
    provider,
  );

  if ((await provider.getNetwork()).chainId !== localChainId) {
    throw new Error("Connect to the demo chain at " + rpcUrl + ".");
  }
  if ((await registry.statusOf(hash)) !== 1n) {
    throw new Error("This PDF is not active in the local registry.");
  }

  db = new DatabaseSync(
    databasePath,
  );

  if (
    !db.prepare("SELECT roll FROM student_accounts WHERE roll = ?").get(roll)
  ) {
    throw new Error(`No login account found for roll ${roll}.`);
  }

  const result = db
    .prepare(
      `
    INSERT INTO student_certificates (hash, roll, file_name, pdf)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(hash) DO NOTHING
  `,
    )
    .run(hash, roll, basename(pdfPath), pdf);

  if (result.changes === 0) {
    const existing = db
      .prepare("SELECT roll FROM student_certificates WHERE hash = ?")
      .get(hash);

    if (existing.roll !== roll) {
      throw new Error("This PDF is already linked to a different student.");
    }
    console.log(`PDF already imported for roll ${roll}.`);
  } else {
    console.log(`PDF imported for roll ${roll}.`);
  }
} catch (error) {
  console.error(error.shortMessage || error.message);
  process.exitCode = 1;
} finally {
  db?.close();
  provider.destroy();
}
