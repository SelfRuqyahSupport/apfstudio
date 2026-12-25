import crypto from 'node:crypto';
import { requireAdmin } from '../lib/auth.js';
import { exchangeTikTokAuthCode, queryTikTokCreatorInfo } from '../lib/publishers/tiktok.js';

const DEFAULT_REDIRECT_URI = (process.env.TIKTOK_REDIRECT_URI || 'https://2dfstudio.selfruqyah.online/scheduler').trim();
const TIKTOK_SCOPES = 'user.info.basic,video.publish,video.upload';

function resolveRedirectUri(input) {
  const raw = String(input || '').trim();
  if (raw && /^https:\/\/(2dfstudio\.selfruqyah\.online|apfstudio\.vercel\.app)\/scheduler\/?$/.test(raw)) {
    return raw.replace(/\/$/, '');
  }
  return DEFAULT_REDIRECT_URI;
}

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;

  if (!process.env.TIKTOK_CLIENT_KEY || !process.env.TIKTOK_CLIENT_SECRET) {
    return res.status(400).json({ ok: false, error: 'TikTok OAuth credentials missing in Vercel env' });
  }

  if (req.method === 'GET') {
    const redirectUri = resolveRedirectUri(req.query?.redirect_uri);
    const state = crypto.randomBytes(16).toString('hex');
    const params = new URLSearchParams({
      client_key: process.env.TIKTOK_CLIENT_KEY.trim(),
      scope: TIKTOK_SCOPES,
      response_type: 'code',
      redirect_uri: redirectUri,
      state,
    });
    return res.status(200).json({
      ok: true,
      authUrl: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
      state,
      redirectUri,
      scopes: TIKTOK_SCOPES,
    });
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const code = String(body.code || '').trim();
    if (!code) {
      return res.status(400).json({ ok: false, error: 'Missing OAuth authorization code' });
    }
    const redirectUri = resolveRedirectUri(body.redirectUri);

    try {
      const auth = await exchangeTikTokAuthCode(code, redirectUri);
      let creator = null;
      let creatorError = null;
      try {
        creator = await queryTikTokCreatorInfo(auth.access_token);
      } catch (err) {
        creatorError = err.message || 'Creator info query failed';
      }
      return res.status(200).json({
        ok: true,
        open_id: auth.open_id,
        scope: auth.scope,
        user: auth.user,
        creator,
        creator_error: creatorError,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'Failed to complete TikTok OAuth login',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}