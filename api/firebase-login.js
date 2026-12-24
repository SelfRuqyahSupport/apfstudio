import { ALLOWED_ADMIN_UIDS, signAdminSession } from '../lib/auth.js';

const DEFAULT_FIREBASE_API_KEY = 'AIzaSyC3t0o6tP_HXNd2XxkmBvl6ROBVWVsUMlQ';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const email = String(body.email || '').trim();
    const password = String(body.password || '').trim();

    if (!email || !password) {
      return res.status(400).json({ ok: false, error: 'ইমেইল এবং পাসওয়ার্ড দুটোই দিন।' });
    }

    const apiKey = process.env.FIREBASE_WEB_API_KEY || DEFAULT_FIREBASE_API_KEY;
    const fbRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    );
    const data = await fbRes.json().catch(() => ({}));

    if (!fbRes.ok || !data.idToken || !data.localId) {
      const code = String(data?.error?.message || 'LOGIN_FAILED');
      if (
        code.includes('INVALID_LOGIN_CREDENTIALS') ||
        code.includes('INVALID_PASSWORD') ||
        code.includes('EMAIL_NOT_FOUND')
      ) {
        return res.status(401).json({ ok: false, error: 'ভুল ইমেইল বা পাসওয়ার্ড!' });
      }
      if (code.includes('TOO_MANY_ATTEMPTS')) {
        return res.status(429).json({ ok: false, error: 'অনেকবার ভুল চেষ্টা হয়েছে—কিছুক্ষণ পর চেষ্টা করুন।' });
      }
      return res.status(401).json({ ok: false, error: code });
    }

    if (!ALLOWED_ADMIN_UIDS.has(data.localId)) {
      return res.status(403).json({
        ok: false,
        error: 'এই অ্যাকাউন্টের অ্যাডমিন অনুমতি নেই (অননুমোদিত UID)!',
      });
    }

    const { token, expiresAt } = signAdminSession({
      uid: data.localId,
      email: data.email || email,
    });

    return res.status(200).json({
      ok: true,
      token,
      uid: data.localId,
      email: data.email || email,
      expiresAt,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server login error' });
  }
}
