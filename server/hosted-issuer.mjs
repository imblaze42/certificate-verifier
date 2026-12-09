import { createHash, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { Contract, FetchRequest, JsonRpcProvider, id, sha256, verifyTypedData } from 'ethers';
import { hostedChainId, hostedRegistryAddress, hostedRpcUrl, hostedPdfLimit, openRegistryAddress } from '../registry-config.mjs';
import { certificateUploadTypes, issuerDomain, studentRequestTypes } from '../issuer-signing.mjs';
import { consumeRequestBudget } from './hosted-rate-limit.mjs';

const deriveKey = promisify(scrypt);
const signaturePattern = /^0x[0-9a-f]{130}$/i;
const hashPattern = /^0x[0-9a-f]{64}$/i;
const issuedTopic = id(openRegistryAddress ? 'CertificateIssued(address,bytes32)' : 'CertificateIssued(bytes32)');
const rpc = new FetchRequest(hostedRpcUrl);
rpc.timeout = 8000;
const provider = new JsonRpcProvider(rpc, Number(hostedChainId));
const registry = new Contract(hostedRegistryAddress, ['function issuer() view returns (address)'], provider);

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function issuerEndpoint(handler, maxBytes) {
  return async (request) => {
    const origin = new URL(request.url).origin;
    if (request.headers.get('origin') !== origin) {
      return reply({ error: 'Open the hosted Admin Portal and try again.' }, 403);
    }
    if (Number(request.headers.get('content-length')) > maxBytes) {
      return reply({ error: 'Request is too large.' }, 413);
    }
    let input;
    try {
      const body = await request.text();
      if (Buffer.byteLength(body) > maxBytes) return reply({ error: 'Request is too large.' }, 413);
      input = JSON.parse(body);
      if (!input || typeof input !== 'object') throw new Error('Invalid body');
    } catch {
      return reply({ error: 'Invalid request.' }, 400);
    }

    try {
      const sql = neon(process.env.DATABASE_URL);
      if (!await consumeRequestBudget(sql, request, 'issuer', 40)) {
        return reply({ error: 'Too many admin requests. Try again in a minute.' }, 429);
      }
      return reply(await handler(sql, input, origin));
    } catch (error) {
      if (error instanceof RequestError) return reply({ error: error.message }, error.status);
      console.error('Hosted issuer request failed:', error.code ?? error.name);
      return reply({ error: 'Issuer service temporarily unavailable. Try again.' }, 503);
    }
  };
}

async function requireIssuer(types, message, signature) {
  if (typeof signature !== 'string' || !signaturePattern.test(signature)) {
    throw new RequestError('Invalid wallet signature.');
  }
  let signer;
  try {
    signer = verifyTypedData(issuerDomain, types, message, signature);
  } catch {
    throw new RequestError('Invalid wallet signature.');
  }
  if (!openRegistryAddress && signer !== await registry.issuer()) {
    throw new RequestError('Sign with the Sepolia registry issuer wallet.', 403);
  }
  return signer.toLowerCase();
}

async function createChallenge(sql, action, student, origin) {
  const challengeId = randomBytes(32).toString('hex');
  const expiresAt = Math.floor(Date.now() / 1000) + 120;
  const expiry = new Date(expiresAt * 1000).toISOString();
  const typedData = {
    site: origin,
    action: student ? 'Register demo student' : 'Read demo student records',
    studentRoll: student?.roll ?? '',
    studentName: student?.name ?? '',
    challenge: '0x' + challengeId,
    expiresAt,
  };
  const message = JSON.stringify(typedData);

  const [, rows] = await sql.transaction([
    sql.query('DELETE FROM issuer_challenges WHERE expires_at <= now()'),
    sql.query(
      'INSERT INTO issuer_challenges (id, action, message, student, expires_at) ' +
      'SELECT $1, $2, $3, $4::jsonb, $5::timestamptz ' +
      'WHERE (SELECT count(*) FROM issuer_challenges WHERE expires_at > now()) < 1000 RETURNING id',
      [challengeId, action, message, student ? JSON.stringify(student) : null, expiry]
    ),
  ]);
  if (!rows.length) throw new RequestError('Too many pending requests. Try again shortly.', 429);
  return { challengeId, typedData };
}

export async function manageStudents(sql, input, origin) {
  if (input.action === 'challenge') {
    const roll = typeof input.roll === 'string' ? input.roll.trim().toUpperCase() : '';
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!roll || roll.length > 30 || !name || name.length > 80) {
      throw new RequestError('Enter a valid demo roll number and student name.');
    }
    return createChallenge(sql, 'register', { roll, name }, origin);
  }
  if (input.action === 'list-challenge') return createChallenge(sql, 'list', null, origin);

  const { action, challengeId, signature } = input;
  if (!['register', 'list'].includes(action) || typeof challengeId !== 'string' || !/^[a-f0-9]{64}$/.test(challengeId)) {
    throw new RequestError('Invalid student request.');
  }

  const condition = ' WHERE id = $1 AND action = $2 AND expires_at > now()';
  const params = [challengeId, action];
  const [challenge] = await sql.query('SELECT message FROM issuer_challenges' + condition, params);
  if (!challenge) throw new RequestError('Request expired or already used. Start again.');
  let typedData;
  try {
    typedData = JSON.parse(challenge.message);
  } catch {
    throw new RequestError('Request expired. Start again.');
  }
  if (typedData?.site !== origin) throw new RequestError('Use the same site that started this request.', 403);
  const signer = await requireIssuer(studentRequestTypes, typedData, signature);
  const workspace = openRegistryAddress ? signer : '';
  const [consumed] = await sql.query('DELETE FROM issuer_challenges' + condition + ' RETURNING student', params);
  if (!consumed) throw new RequestError('Request expired or already used. Start again.');

  if (action === 'list') {
    const students = await sql.query(
      "SELECT s.roll, s.name, COALESCE(jsonb_agg(jsonb_build_object('hash', c.hash, 'fileName', c.file_name) " +
      "ORDER BY c.file_name, c.hash) FILTER (WHERE c.hash IS NOT NULL), '[]'::jsonb) AS certificates " +
      "FROM student_accounts s LEFT JOIN student_certificates c ON c.roll = s.roll AND c.workspace = s.workspace " +
      "WHERE s.workspace = $1 GROUP BY s.roll, s.name ORDER BY s.roll", [workspace]
    );
    return { students, workspace };
  }

  const { roll, name } = consumed.student;
  const password = randomBytes(18).toString('base64url');
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  const rows = await sql.query(
    "INSERT INTO student_accounts (roll, name, password_salt, password_hash, workspace, login_digest) " +
    "VALUES ($1, $2, decode($3, 'hex'), decode($4, 'hex'), $5, $6) ON CONFLICT (workspace, roll) DO NOTHING RETURNING roll",
    [roll, name, salt.toString('hex'), hash.toString('hex'), workspace, createHash('sha256').update(password).digest('hex')]
  );
  if (!rows.length) throw new RequestError('A login already exists for roll ' + roll + '.', 409);
  return { roll, name, password, workspace };
}

export async function storeCertificate(sql, input, origin) {
  const { roll, fileName, transactionHash, pdfBase64, signature, expiresAt } = input;
  if (typeof roll !== 'string' || !roll || roll.length > 30 || roll !== roll.trim().toUpperCase()
    || typeof fileName !== 'string' || !fileName || fileName.length > 255 || /[/\\\x00-\x1f]/.test(fileName)
    || typeof transactionHash !== 'string' || !hashPattern.test(transactionHash) || typeof pdfBase64 !== 'string') {
    throw new RequestError('Invalid certificate upload.');
  }

  const pdf = Buffer.from(pdfBase64, 'base64');
  if (pdf.length > hostedPdfLimit || pdf.toString('base64') !== pdfBase64
    || !pdf.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
    throw new RequestError('Choose a valid PDF up to 3 MiB.');
  }
  const hash = sha256(pdf);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 300) {
    throw new RequestError('PDF upload signature expired. Start again.');
  }
  const signer = await requireIssuer(certificateUploadTypes, {
    site: origin, studentRoll: roll, fileName, pdfHash: hash,
    issueTransaction: transactionHash, expiresAt,
  }, signature);
  const workspace = openRegistryAddress ? signer : '';
  const receipt = await provider.getTransactionReceipt(transactionHash);
  const issued = receipt?.logs.some((log) =>
    log.address.toLowerCase() === (openRegistryAddress || hostedRegistryAddress).toLowerCase()
    && log.topics[0] === issuedTopic
    && (openRegistryAddress
      ? log.topics[1] === '0x' + signer.slice(2).padStart(64, '0') && log.topics[2] === hash
      : log.topics[1] === hash));
  if (receipt?.status !== 1 || receipt.from.toLowerCase() !== signer || !issued) {
    throw new RequestError('No confirmed Sepolia issue transaction matches this PDF.');
  }

  const [saved] = await sql.query(
    "INSERT INTO student_certificates AS certificate (hash, roll, file_name, pdf, workspace) " +
    "SELECT $1, roll, $3, decode($4, 'base64'), workspace FROM student_accounts WHERE roll = $2 AND workspace = $5 " +
    "ON CONFLICT (workspace, hash) DO UPDATE SET hash = EXCLUDED.hash WHERE certificate.roll = EXCLUDED.roll RETURNING roll",
    [hash, roll, fileName, pdfBase64, workspace]
  );
  if (!saved) throw new RequestError('Check the student account and whether this PDF belongs to a different student.', 409);
  return { hash, roll };
}
