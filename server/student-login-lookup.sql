ALTER TABLE student_accounts ADD COLUMN IF NOT EXISTS login_digest TEXT;
CREATE INDEX IF NOT EXISTS student_accounts_login_lookup ON student_accounts (roll, login_digest);
