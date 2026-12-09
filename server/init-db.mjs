import { mkdirSync } from "node:fs";
import { databasePath, dataFolder } from "./db-path.mjs";
import { DatabaseSync } from "node:sqlite";

mkdirSync(dataFolder, { recursive: true });

const db = new DatabaseSync(databasePath);

try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_accounts (
      roll TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      password_salt BLOB NOT NULL,
      password_hash BLOB NOT NULL
    ) STRICT;
     CREATE TABLE IF NOT EXISTS student_certificates (
  hash TEXT PRIMARY KEY NOT NULL,
  roll TEXT NOT NULL REFERENCES student_accounts(roll),
  file_name TEXT NOT NULL,
  pdf BLOB NOT NULL
) STRICT;
  `);

  console.log("Student database ready.");
} finally {
  db.close();
}
