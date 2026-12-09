import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

function tokenHash(request) {
  const cookie = request.headers.get('cookie') ?? '';
  const token = cookie.match(/(?:^|;\s*)certificate_verifier_demo_session=([a-f0-9]{64})(?=;|$)/)?.[1];
  return token ? createHash('sha256').update(token).digest('hex') : null;
}

function reply(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

function endpoint(handler) {
  return async (request) => {
    try {
      return await handler(request, neon(process.env.DATABASE_URL));
    } catch (error) {
      console.error('Student portal request failed:', error.code ?? error.name);
      return reply({ error: 'Student portal is temporarily unavailable.' }, 500);
    }
  };
}

async function findStudent(request, sql) {
  const token = tokenHash(request);
  if (!token) return null;

  const [student] = await sql`
    SELECT accounts.roll, accounts.name, accounts.workspace AS issuer
    FROM student_sessions AS sessions
    JOIN student_accounts AS accounts ON accounts.roll = sessions.roll AND accounts.workspace = sessions.workspace
    WHERE sessions.token_hash = ${token} AND sessions.expires_at > now()
  `;
  return student ?? null;
}

export const session = endpoint(async (request, sql) =>
  reply({ student: await findStudent(request, sql) })
);

export const logout = endpoint(async (request, sql) => {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return reply({ error: 'Open the Student Portal and try again.' }, 403);
  }
  const token = tokenHash(request);
  if (token) await sql`DELETE FROM student_sessions WHERE token_hash = ${token}`;

  return reply({ student: null }, 200, {
    'Set-Cookie': 'certificate_verifier_demo_session=; Secure; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0',
  });
});

export const certificates = endpoint(async (request, sql) => {
  const student = await findStudent(request, sql);
  if (!student) return reply({ error: 'Please log in first.' }, 401);

  const certificates = await sql`
    SELECT hash, file_name AS "fileName", workspace AS issuer
    FROM student_certificates WHERE roll = ${student.roll} AND workspace = ${student.issuer}
    ORDER BY file_name, hash
  `;
  return reply({ certificates });
});

export const pdf = endpoint(async (request, sql) => {
  const student = await findStudent(request, sql);
  if (!student) return reply({ error: 'Please log in first.' }, 401);

  const url = new URL(request.url);
  const hash = url.pathname.match(/^\/api\/certificates\/(0x[a-f0-9]{64})\/pdf$/)?.[1]
    ?? url.searchParams.get('hash');
  if (!/^0x[a-f0-9]{64}$/.test(hash ?? '')) {
    return reply({ error: 'Certificate not found.' }, 404);
  }

  const [certificate] = await sql`
    SELECT encode(pdf, 'base64') AS content
    FROM student_certificates WHERE roll = ${student.roll} AND workspace = ${student.issuer} AND hash = ${hash}
  `;
  if (!certificate) return reply({ error: 'Certificate not found.' }, 404);

  return new Response(Buffer.from(certificate.content, 'base64'), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
