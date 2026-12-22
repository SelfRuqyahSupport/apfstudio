import { requireAdmin } from '../lib/auth.js';
import { publishTikTok, fetchTikTokPublishStatus } from '../lib/publishers/tiktok.js';

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;

  if (req.method === 'GET') {
    const publishId = String(req.query?.publish_id || '').trim();
    if (!publishId) {
      return res.status(400).json({ ok: false, error: 'Missing publish_id' });
    }
    try {
      const status = await fetchTikTokPublishStatus(publishId);
      return res.status(200).json({ ok: true, status });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'Failed to fetch TikTok publish status',
      });
    }
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const videoUrl = String(body.video_url || '').trim();
    if (!videoUrl) {
      return res.status(400).json({ ok: false, error: 'Missing video_url' });
    }

    try {
      const result = await publishTikTok({
        video_url: videoUrl,
        tiktok: body.tiktok || {},
      });
      if (!result.ok) {
        return res.status(400).json({
          ok: false,
          error: result.error || 'TikTok publish failed',
        });
      }
      return res.status(200).json({
        ok: true,
        publish_id: result.id,
        mode: result.mode,
        transfer: result.transfer,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err.message || 'TikTok publish failed',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
