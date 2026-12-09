ALTER TABLE student_accounts ADD COLUMN workspace TEXT NOT NULL DEFAULT '';
ALTER TABLE student_certificates ADD COLUMN workspace TEXT NOT NULL DEFAULT '';
ALTER TABLE student_sessions ADD COLUMN workspace TEXT NOT NULL DEFAULT '';

ALTER TABLE student_certificates DROP CONSTRAINT student_certificates_roll_fkey;
ALTER TABLE student_sessions DROP CONSTRAINT student_sessions_roll_fkey;
ALTER TABLE student_accounts DROP CONSTRAINT student_accounts_pkey;
ALTER TABLE student_certificates DROP CONSTRAINT student_certificates_pkey;

ALTER TABLE student_accounts
  ADD PRIMARY KEY (workspace, roll),
  ADD CHECK (workspace = '' OR workspace ~ '^0x[0-9a-f]{40}$');

ALTER TABLE student_certificates
  ADD PRIMARY KEY (workspace, hash),
  ADD FOREIGN KEY (workspace, roll) REFERENCES student_accounts (workspace, roll);

ALTER TABLE student_sessions
  ADD FOREIGN KEY (workspace, roll) REFERENCES student_accounts (workspace, roll) ON DELETE CASCADE;

CREATE INDEX student_certificates_workspace_roll ON student_certificates (workspace, roll);
