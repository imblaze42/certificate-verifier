import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { consumeRequestBudget } from './hosted-rate-limit.mjs';

const deriveKey = promisify(scrypt);

function reply(status, data, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export async function POST(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return reply(403, { error: 'Login must be submitted from the Student Portal.' });
  }

  const body = await request.text();
  if (Buffer.byteLength(body) > 2048) {
    return reply(413, { error: 'Login request is too large.' });
  }

  let fields;
  try {
    fields = JSON.parse(body);
  } catch {
    return reply(400, { error: 'Invalid login request.' });
  }

  const roll = typeof fields?.roll === 'string' ? fields.roll.trim().toUpperCase() : '';
  const password = fields?.password;
  if (!roll || roll.length > 30 || typeof password !== 'string' || !password || password.length > 256) {
    return reply(400, { error: 'Enter your roll number and password.' });
  }

  try {
    const sql = neon(process.env.DATABASE_URL);
    if (!await consumeRequestBudget(sql, request, 'student-login', 12)) {
      return reply(429, { error: 'Too many login attempts. Try again in a minute.' }, { 'Retry-After': '60' });
    }
    const digest = createHash('sha256').update(password).digest('hex');
    const candidates = await sql.query(
      "SELECT roll, name, workspace, encode(password_salt, 'hex') AS salt, " +
      "encode(password_hash, 'hex') AS hash FROM student_accounts " +
      "WHERE roll = $1 AND (login_digest = $2 OR login_digest IS NULL)",
      [roll, digest],
    );
    const matches = [];
    for (const candidate of candidates.length ? candidates : [null]) {
      const salt = candidate ? Buffer.from(candidate.salt, 'hex') : Buffer.alloc(16);
      const expected = candidate ? Buffer.from(candidate.hash, 'hex') : Buffer.alloc(64);
      const actual = await deriveKey(password, salt, 64, {
        N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024,
      });
      if (candidate && expected.length === actual.length && timingSafeEqual(actual, expected)) {
        matches.push(candidate);
      }
    }
    if (matches.length !== 1) {
      return reply(401, { error: 'Incorrect roll number or password.' });
    }
    const [account] = matches;
    const { workspace } = account;

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const previous = request.headers.get('cookie')?.match(/(?:^|;\s*)certificate_verifier_demo_session=([a-f0-9]{64})(?=;|$)/)?.[1];
    const previousHash = previous ? createHash('sha256').update(previous).digest('hex') : null;
    await sql.transaction([
      sql`DELETE FROM student_sessions WHERE expires_at <= now() OR token_hash = ${previousHash}`,
      sql`INSERT INTO student_sessions (token_hash, roll, expires_at, workspace)
          VALUES (${tokenHash}, ${roll}, now() + interval '1 hour', ${workspace})`,
    ]);

    return reply(200, { student: { roll: account.roll, name: account.name, issuer: workspace } }, {
      'Set-Cookie': `certificate_verifier_demo_session=${token}; Secure; HttpOnly; SameSite=Strict; Path=/api; Max-Age=3600`,
    });
  } catch (error) {
    console.error('Student login failed:', error.code ?? error.name);
    return reply(500, { error: 'Could not sign in. Try again.' });
  }
}
