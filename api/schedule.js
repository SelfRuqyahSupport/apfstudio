import { getSupabase } from '../lib/supabase.js';
import { requireAdmin } from '../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requireAdmin(req, res)) return;
  try {
    const body = req.body || {};
    if (!body.schedule_at) {
      return res.status(400).json({ error: 'schedule_at is required' });
    }
    if (!body.video_url) {
      return res.status(400).json({ error: 'Original video_url is required for cloud scheduling' });
    }
    const supabase = getSupabase();
    const row = {
      title: String(body.title || 'Untitled Post').slice(0, 200),
      status: 'scheduled',
      schedule_at: body.schedule_at,
      video_url: body.video_url,
      thumb_url: body.thumb_url || null,
      video_meta: body.video_meta || null,
      facebook: body.facebook || { enabled: false },
      youtube: body.youtube || { enabled: false },
      tiktok: body.tiktok || { enabled: false },
      instagram: body.instagram || { enabled: false },
    };
    const { data, error } = await supabase
      .from('scheduled_posts')
      .insert(row)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    return res.status(201).json({ ok: true, item: data });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to schedule post' });
  }
}
