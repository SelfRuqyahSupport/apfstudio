import crypto from 'crypto';

export const ALLOWED_ADMIN_UIDS = new Set([
  'uT56bw1QRNbDPvQSj5SDuz9Pf4l2',
  'RTenbWIvhiMFM6ewriTHZdczPwb2',
]);

function getSigningSecret() {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.ADMIN_PIN ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.TIKTOK_CLIENT_SECRET ||
    '';
  if (!secret) {
    throw new Error('Server signing secret is not configured');
  }
  return secret;
}

export function signAdminSession({ uid, email, ttlMs = 12 * 60 * 60 * 1000 }) {
  const payload = {
    uid: String(uid || ''),
    email: String(email || ''),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return { token: `${encoded}.${sig}`, expiresAt: payload.exp };
}

export function verifyAdminSession(token) {
  try {
    const raw = String(token || '').trim();
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.uid || !ALLOWED_ADMIN_UIDS.has(payload.uid)) return null;
    if (!payload.exp || Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function requireAdmin(req, res) {
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = String(
    req.headers?.['x-admin-token'] ||
      bearer ||
      req.headers?.['x-admin-pin'] ||
      ''
  ).trim();

  const session = verifyAdminSession(token);
  if (session) {
    req.adminUser = session;
    return true;
  }

  res.status(401).json({
    error: 'অ্যাডমিন লগইন প্রয়োজন।',
  });
  return false;
}

export function isPinRequired() {
  return true;
}
