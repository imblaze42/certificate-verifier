import { databasePath } from "./db-path.mjs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Contract, JsonRpcProvider, verifyMessage } from "ethers";
import { registerStudentAccount } from "./register-student-account.mjs";

import { localChainId, registryAddress, rpcUrl } from "../registry-config.mjs";
const challenges = new Map();

function createChallenge(action, student) {
  const now = Date.now();

  for (const [id, challenge] of challenges) {
    if (challenge.expiresAt <= now) challenges.delete(id);
  }
  if (challenges.size >= 100) {
    throw new Error("Too many pending requests. Try again shortly.");
  }

  const challengeId = randomBytes(32).toString("hex");
  const expiresAt = now + 120_000;
  const purpose =
    action === "list" ? "read student records" : "create student login";
  const lines = [
    `Certificate Verifier: ${purpose}`,
    "Chain: " + localChainId,
    `Registry: ${registryAddress}`,
  ];

  if (student) lines.push(`Student: ${JSON.stringify(student)}`);

  lines.push(
    `Challenge: ${challengeId}`,
    `Expires: ${new Date(expiresAt).toISOString()}`,
  );

  const message = lines.join("\n");
  challenges.set(challengeId, { action, student, message, expiresAt });
  return { challengeId, message };
}

function listStudents() {
  const db = new DatabaseSync(
    databasePath,
    { readOnly: true },
  );

  try {
    const rows = db.prepare(`
      SELECT s.roll, s.name, c.hash, c.file_name AS fileName
      FROM student_accounts AS s
      LEFT JOIN student_certificates AS c ON c.roll = s.roll
      ORDER BY s.roll, c.file_name, c.hash
    `).all();
    const students = new Map();

    for (const row of rows) {
      if (!students.has(row.roll)) {
        students.set(row.roll, { roll: row.roll, name: row.name, certificates: [] });
      }
      if (row.hash) {
        students.get(row.roll).certificates.push({ hash: row.hash, fileName: row.fileName });
      }
    }
    return [...students.values()];
  } finally {
    db.close();
  }
}

export async function handleIssuerRegistration(input) {
  if (input.action === "challenge") {
    const roll =
      typeof input.roll === "string" ? input.roll.trim().toUpperCase() : "";
    const name = typeof input.name === "string" ? input.name.trim() : "";

    if (!roll || roll.length > 30 || !name || name.length > 80) {
      throw new Error("Enter a valid roll number and student name.");
    }

    return createChallenge("register", { roll, name });
  }

  if (input.action === "list-challenge") {
    return createChallenge("list");
  }

  if (
    !["register", "list"].includes(input.action) ||
    typeof input.challengeId !== "string" ||
    !/^[0-9a-f]{64}$/.test(input.challengeId) ||
    typeof input.signature !== "string" ||
    !/^0x[0-9a-f]{130}$/i.test(input.signature)
  ) {
    throw new Error("Invalid student request.");
  }

  const challenge = challenges.get(input.challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    challenges.delete(input.challengeId);
    throw new Error("Request expired. Start again.");
  }
  if (challenge.action !== input.action) {
    throw new Error("Signature request does not match this action.");
  }

  const signer = verifyMessage(challenge.message, input.signature);
  const provider = new JsonRpcProvider(rpcUrl);

  try {
    const registry = new Contract(
      registryAddress,
      ["function issuer() view returns (address)"],
      provider,
    );
    const [network, issuer] = await Promise.all([
      provider.getNetwork(),
      registry.issuer(),
    ]);

    if (
      network.chainId !== localChainId ||
      signer.toLowerCase() !== issuer.toLowerCase()
    ) {
      throw new Error("Sign with the demo issuer wallet.");
    }

    if (
      challenge.expiresAt <= Date.now() ||
      !challenges.delete(input.challengeId)
    ) {
      throw new Error("Request expired or was already used.");
    }

    if (input.action === "list") {
      return { students: listStudents() };
    }

    return await registerStudentAccount(challenge.student);
  } finally {
    provider.destroy();
  }
}
