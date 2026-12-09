import { createHash } from 'node:crypto';

export async function consumeRequestBudget(sql, request, scope, limit) {
  const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'unknown';
  const bucket = Math.floor(Date.now() / 60000);
  const key = createHash('sha256').update(scope + '\n' + ip + '\n' + bucket).digest('hex');
  const expiresAt = new Date((bucket + 2) * 60000).toISOString();

  const [, rows] = await sql.transaction([
    sql.query('DELETE FROM request_budgets WHERE expires_at <= now()'),
    sql.query(
      'INSERT INTO request_budgets (key, hits, expires_at) VALUES ($1, 1, $2::timestamptz) ' +
      'ON CONFLICT (key) DO UPDATE SET hits = request_budgets.hits + 1 ' +
      'WHERE request_budgets.hits < $3 RETURNING hits',
      [key, expiresAt, limit],
    ),
  ]);
  return rows.length > 0;
}
