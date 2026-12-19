import { getSupabase } from '../lib/supabase.js';
import { requireAdmin } from '../lib/auth.js';

export default async function handler(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const supabase = getSupabase();

    if (req.method === 'GET') {
      const { data, error } = await supabase
        .from('scheduled_posts')
        .select('*')
        .order('schedule_at', { ascending: true })
        .limit(100);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true, items: data || [] });
    }

    if (req.method === 'PATCH') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const id = body.id || req.query.id;
      if (!id) return res.status(400).json({ error: 'id is required' });

      const { data: existing, error: fetchErr } = await supabase
        .from('scheduled_posts')
        .select('*')
        .eq('id', id)
        .single();
      if (fetchErr || !existing) {
        return res.status(404).json({ error: fetchErr?.message || 'Post not found' });
      }

      const patch = { updated_at: new Date().toISOString() };
      if (typeof body.title === 'string' && body.title.trim()) {
        patch.title = body.title.trim();
      }
      if (body.schedule_at) {
        const d = new Date(body.schedule_at);
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ error: 'Invalid schedule_at timestamp' });
        }
        patch.schedule_at = d.toISOString();
      }

      const platformKeys = ['facebook', 'youtube', 'tiktok', 'instagram'];
      for (const key of platformKeys) {
        if (body[key] && typeof body[key] === 'object') {
          const merged = { ...(existing[key] || {}), ...body[key] };
          if (merged.schedule_at) {
            const pd = new Date(merged.schedule_at);
            if (!Number.isNaN(pd.getTime())) merged.schedule_at = pd.toISOString();
          }
          patch[key] = merged;
        }
      }

      // If rescheduling a failed/partial post, re-arm it as scheduled/partial
      if (body.rearm === true && existing.status !== 'published') {
        const prevResults = { ...(existing.publish_results || {}) };
        for (const key of platformKeys) {
          if (prevResults[key] && prevResults[key].ok !== true) {
            prevResults[key] = { ...prevResults[key], attempts: 0 };
          }
        }
        patch.publish_results = prevResults;
        const anyOk = platformKeys.some(k => prevResults[k]?.ok === true);
        patch.status = anyOk ? 'partial' : 'scheduled';
      }

      const { data: updated, error: updErr } = await supabase
        .from('scheduled_posts')
        .update(patch)
        .eq('id', id)
        .select()
        .single();

      if (updErr) return res.status(500).json({ error: updErr.message });
      return res.status(200).json({ ok: true, item: updated });
    }

    if (req.method === 'DELETE') {
      const id = req.query.id;
      if (!id) return res.status(400).json({ error: 'id is required' });
      const { error } = await supabase.from('scheduled_posts').delete().eq('id', id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Queue error' });
  }
}
