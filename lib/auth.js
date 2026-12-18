import crypto from 'node:crypto';

export function isPinRequired() {
  return Boolean(process.env.ADMIN_PIN);
}

export function requireAdmin(req, res) {
  const expected = process.env.ADMIN_PIN;
  if (!expected) return true; // Optional in local/testing until ADMIN_PIN is set in Vercel env

  const provided = String(req.headers['x-admin-pin'] || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(String(expected));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Invalid or missing ADMIN_PIN' });
    return false;
  }
  return true;
}
