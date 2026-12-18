import { getSupabase } from '../../lib/supabase.js';
import { publishFacebookReel } from '../../lib/publishers/facebook.js';
import { publishInstagramReel } from '../../lib/publishers/instagram.js';
import { publishYouTubeShort } from '../../lib/publishers/youtube.js';
import { publishTikTok } from '../../lib/publishers/tiktok.js';

const MAX_RETRIES = 3;

function isDue(platformCfg, baseScheduleAt, nowMs) {
  const target = platformCfg?.schedule_at || baseScheduleAt;
  if (!target) return false;
  const ts = new Date(target).getTime();
  return !Number.isNaN(ts) && ts <= nowMs;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET) {
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  try {
    const supabase = getSupabase();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const { data: candidates, error } = await supabase
      .from('scheduled_posts')
      .select('*')
      .in('status', ['scheduled', 'partial'])
      .order('schedule_at', { ascending: true })
      .limit(20);

    if (error) return res.status(500).json({ error: error.message });
    if (!candidates || !candidates.length) {
      return res.status(200).json({ ok: true, processed: 0 });
    }

    const platformMap = [
      { key: 'facebook', fn: publishFacebookReel },
      { key: 'youtube', fn: publishYouTubeShort },
      { key: 'tiktok', fn: publishTikTok },
      { key: 'instagram', fn: publishInstagramReel },
    ];

    const summary = [];

    for (const post of candidates) {
      const enabledKeys = platformMap.filter(p => post[p.key]?.enabled).map(p => p.key);
      if (!enabledKeys.length) continue;

      const prevResults = { ...(post.publish_results || {}) };
      const results = { ...prevResults };
      let touched = false;

      for (const { key, fn } of platformMap) {
        if (!post[key]?.enabled) continue;
        const prev = results[key] || {};
        // Skip already published platforms (no double posting)
        if (prev.ok === true) continue;
        // Stop retrying permanent failures after MAX_RETRIES attempts
        if (!prev.pending && (prev.attempts || 0) >= MAX_RETRIES) continue;
        // Respect each platform's own schedule_at time
        if (!isDue(post[key], post.schedule_at, nowMs)) continue;

        touched = true;
        try {
          const out = await fn(post, prev);
          if (out.ok === true) {
            results[key] = { ...out, attempts: (prev.attempts || 0) + 1 };
          } else if (out.pending === true) {
            // IG container processing does NOT burn a retry attempt
            results[key] = { ...out, attempts: prev.attempts || 0 };
          } else {
            results[key] = { ...out, attempts: (prev.attempts || 0) + 1 };
          }
        } catch (err) {
          results[key] = {
            ok: false,
            error: err.message || `${key} publish error`,
            attempts: (prev.attempts || 0) + 1,
          };
        }
      }

      if (!touched) continue;

      const enabledResults = enabledKeys.map(k => results[k]).filter(Boolean);
      const okCount = enabledResults.filter(r => r.ok === true).length;
      const pendingCount = enabledResults.filter(r => r.pending === true).length;
      const missingCount = enabledKeys.length - enabledResults.length;
      const stillRetryable = enabledResults.some(
        r => r.ok === false && !r.pending && (r.attempts || 0) < MAX_RETRIES
      );

      let nextStatus = 'scheduled';
      if (okCount === enabledKeys.length) {
        nextStatus = 'published';
      } else if (pendingCount > 0 || missingCount > 0 || stillRetryable) {
        nextStatus = okCount > 0 ? 'partial' : 'scheduled';
      } else {
        // Every remaining failure hit MAX_RETRIES
        nextStatus = okCount > 0 ? 'partial' : 'failed';
      }

      await supabase
        .from('scheduled_posts')
        .update({
          status: nextStatus,
          publish_results: results,
          updated_at: nowIso,
        })
        .eq('id', post.id);

      summary.push({ id: post.id, title: post.title, status: nextStatus, results });
    }

    return res.status(200).json({ ok: true, processed: summary.length, summary });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Cron execution failed' });
  }
}
