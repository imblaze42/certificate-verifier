import { databasePath } from "./db-path.mjs";
import { randomBytes, scryptSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const roll = (process.argv[2] ?? "").trim().toUpperCase();
const name = (process.argv[3] ?? "").trim();

if (!roll || roll.length > 30 || !name || name.length > 80) {
  console.error('Usage: node server/create-student.mjs 101 "Demo Student"');
  process.exit(1);
}

const password = randomBytes(18).toString("base64url");
const salt = randomBytes(16);
const hash = scryptSync(password, salt, 64, {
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
    console.log(`A login account already exists for roll ${roll}.`);
  } else {
    console.log(`Login account created for roll ${roll}.`);
    console.log(`Generated password: ${password}`);
  }
} finally {
  db.close();
}
