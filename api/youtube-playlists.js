import { requireAdmin } from '../lib/auth.js';
import { getYouTubeAccessToken } from '../lib/publishers/youtube.js';

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.YT_CLIENT_ID || !process.env.YT_CLIENT_SECRET || !process.env.YT_REFRESH_TOKEN) {
    return res.status(400).json({ ok: false, error: 'YouTube OAuth credentials missing' });
  }

  try {
    const accessToken = await getYouTubeAccessToken();
    const ytRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    const data = await ytRes.json().catch(() => ({}));

    if (ytRes.status === 403) {
      return res.status(200).json({
        ok: false,
        needsScope: true,
        error: 'Playlist লোড করতে OAuth Playground-এ https://www.googleapis.com/auth/youtube স্কোপ দিয়ে নতুন YT_REFRESH_TOKEN নিতে হবে।',
      });
    }

    if (!ytRes.ok) {
      return res.status(ytRes.status).json({
        ok: false,
        error: data.error?.message || 'Failed to fetch YouTube playlists',
      });
    }

    const playlists = (data.items || []).map((item) => ({
      id: item.id,
      title: item.snippet?.title || 'Untitled Playlist',
      count: item.contentDetails?.itemCount ?? 0,
    }));

    return res.status(200).json({ ok: true, playlists });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Playlist fetch error' });
  }
}
