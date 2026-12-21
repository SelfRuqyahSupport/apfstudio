import { requireAdmin } from '../lib/auth.js';
import { queryTikTokCreatorInfo } from '../lib/publishers/tiktok.js';

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.TIKTOK_CLIENT_KEY || !process.env.TIKTOK_CLIENT_SECRET) {
    return res.status(400).json({ ok: false, error: 'TikTok OAuth credentials missing' });
  }

  try {
    const creator = await queryTikTokCreatorInfo();
    return res.status(200).json({ ok: true, creator });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Failed to load TikTok creator info',
    });
  }
}
