import { getSupabase, hasDatabase } from '../supabase.js';

async function loadSavedTikTokToken() {
  if (!hasDatabase()) return null;
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('oauth_tokens')
      .select('access_token, refresh_token, expires_at, seed_refresh_token')
      .eq('provider', 'tiktok')
      .maybeSingle();
    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
}

async function saveTikTokToken(record) {
  if (!hasDatabase()) return;
  try {
    const supabase = getSupabase();
    await supabase.from('oauth_tokens').upsert(
      {
        provider: 'tiktok',
        access_token: record.access_token,
        refresh_token: record.refresh_token,
        expires_at: record.expires_at,
        seed_refresh_token: record.seed_refresh_token,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'provider' }
    );
  } catch {
    // Non-fatal if oauth_tokens table is not created yet
  }
}

async function getTikTokAccessToken() {
  const clientKey = (process.env.TIKTOK_CLIENT_KEY || '').trim();
  const clientSecret = (process.env.TIKTOK_CLIENT_SECRET || '').trim();
  const envRefreshToken = (process.env.TIKTOK_REFRESH_TOKEN || '').trim();
  const envAccessToken = (process.env.TIKTOK_ACCESS_TOKEN || '').trim();

  if (clientKey && clientSecret && envRefreshToken) {
    const saved = await loadSavedTikTokToken();
    const sameSeed = saved && saved.seed_refresh_token === envRefreshToken;

    // Reuse cached access_token if still valid for at least 5 more minutes
    if (sameSeed && saved.access_token && saved.expires_at) {
      const expMs = new Date(saved.expires_at).getTime();
      if (!Number.isNaN(expMs) && expMs > Date.now() + 5 * 60 * 1000) {
        return saved.access_token;
      }
    }

    // Use the latest rotated refresh_token from Supabase if available for this seed
    const activeRefreshToken = (sameSeed && saved.refresh_token ? saved.refresh_token : envRefreshToken).trim();

    const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: activeRefreshToken,
      }),
    });
    const data = await res.json();
    if (res.ok && data.access_token) {
      const expiresInSec = Number(data.expires_in) || 7200;
      const nextRefresh = (data.refresh_token || activeRefreshToken).trim();
      await saveTikTokToken({
        access_token: data.access_token,
        refresh_token: nextRefresh,
        expires_at: new Date(Date.now() + expiresInSec * 1000).toISOString(),
        seed_refresh_token: envRefreshToken,
      });
      return data.access_token;
    }
    throw new Error(data.error_description || data.error || `TikTok refresh failed (${res.status})`);
  }

  return envAccessToken;
}

export async function publishTikTok(post) {
  let token = '';
  try {
    token = await getTikTokAccessToken();
  } catch (err) {
    return { ok: false, error: err.message || 'TikTok token refresh failed' };
  }

  if (!token) return { skipped: true, ok: false, error: 'TikTok access token missing' };
  if (!post.video_url) return { ok: false, error: 'Missing original video_url' };

  // Fetch untouched original MP4 from Cloudflare R2 / Supabase Storage
  const videoRes = await fetch(post.video_url);
  if (!videoRes.ok) {
    return { ok: false, error: `Failed to fetch original MP4 (${videoRes.status})` };
  }
  const videoBuf = Buffer.from(await videoRes.arrayBuffer());
  const videoSize = videoBuf.byteLength;
  const contentType = videoRes.headers.get('content-type') || 'video/mp4';

  // TikTok FILE_UPLOAD chunking rules:
  // <= 64 MB -> single chunk; > 64 MB -> 10 MB chunks (merge remainder into final chunk)
  const CHUNK_SIZE = videoSize <= 64 * 1024 * 1024 ? videoSize : 10 * 1024 * 1024;
  const totalChunkCount = Math.max(1, Math.floor(videoSize / CHUNK_SIZE));

  const rawCaption = String(post.tiktok?.caption || '').trim();
  const rawTags = String(post.tiktok?.tags || '').trim();
  // Avoid duplicating hashtags that are already included inside caption
  const missingTags = rawTags
    ? rawTags.split(/\s+/).filter(tag => tag && !rawCaption.includes(tag)).join(' ')
    : '';
  const title = [rawCaption, missingTags].filter(Boolean).join(' ').slice(0, 2200);

  const postMode = post.tiktok?.post_mode || (post.tiktok?.privacy && post.tiktok.privacy !== 'SELF_ONLY' ? 'direct' : 'inbox');
  const isDirect = postMode === 'direct';
  const privacy = post.tiktok?.privacy || 'SELF_ONLY';

  // FILE_UPLOAD requires NO domain verification on TikTok Developer Portal
  const endpoint = isDirect
    ? 'https://open.tiktokapis.com/v2/post/publish/video/init/'
    : 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';

  const sourceInfo = {
    source: 'FILE_UPLOAD',
    video_size: videoSize,
    chunk_size: CHUNK_SIZE,
    total_chunk_count: totalChunkCount,
  };

  const initBody = isDirect
    ? {
        post_info: {
          title,
          privacy_level: privacy,
          disable_comment: post.tiktok?.allow_comment === false,
          disable_duet: post.tiktok?.allow_duet === false,
          disable_stitch: post.tiktok?.allow_stitch === false,
          brand_content_toggle: !!post.tiktok?.brand_content,
          brand_organic_toggle: !!post.tiktok?.brand_organic,
        },
        source_info: sourceInfo,
      }
    : { source_info: sourceInfo };

  const initRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(initBody),
  });

  const initData = await initRes.json();
  if (!initRes.ok || initData.error?.code !== 'ok' || !initData.data?.upload_url) {
    return {
      ok: false,
      error: initData.error?.message || `TikTok init failed (${initRes.status})`,
    };
  }

  const uploadUrl = initData.data.upload_url;

  // Upload untouched original MP4 bytes chunk-by-chunk
  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * CHUNK_SIZE;
    const end = i === totalChunkCount - 1 ? videoSize : start + CHUNK_SIZE;
    const chunk = videoBuf.subarray(start, end);

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(chunk.byteLength),
        'Content-Range': `bytes ${start}-${end - 1}/${videoSize}`,
      },
      body: chunk,
    });

    if (!putRes.ok) {
      const errTxt = await putRes.text().catch(() => '');
      return {
        ok: false,
        error: `TikTok chunk ${i + 1}/${totalChunkCount} failed (${putRes.status}): ${errTxt.slice(0, 200)}`,
      };
    }
  }

  return { ok: true, id: initData.data.publish_id, mode: privacy, transfer: 'FILE_UPLOAD' };
}