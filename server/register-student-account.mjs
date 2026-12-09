import { databasePath } from "./db-path.mjs";
import { randomBytes, scrypt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const hashPassword = promisify(scrypt);

export async function registerStudentAccount(input) {
  const roll =
    typeof input?.roll === "string" ? input.roll.trim().toUpperCase() : "";
  const name = typeof input?.name === "string" ? input.name.trim() : "";

  if (!roll || roll.length > 30 || !name || name.length > 80) {
    throw new Error("Enter a valid roll number and student name.");
  }

  const password = randomBytes(18).toString("base64url");
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 256 * 1024 * 1024,
  });

  const db = new DatabaseSync(
    databasePath,
  );

  try {
    const result = db
      .prepare(
        `
      INSERT INTO student_accounts (roll, name, password_salt, password_hash)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(roll) DO NOTHING
    `,
      )
      .run(roll, name, salt, hash);

    if (result.changes === 0) {
      throw new Error(`A login account already exists for roll ${roll}.`);
    }

    return { roll, name, password };
  } finally {
    db.close();
  }
}
