import { getSupabase } from '../supabase.js';

const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIKTOK_CREATOR_INFO_URL = 'https://open.tiktokapis.com/v2/post/publish/creator_info/query/';
const TIKTOK_USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name';
const TIKTOK_PUBLISH_STATUS_URL = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/';
const ACCESS_TOKEN_BUFFER_MS = 5 * 60 * 1000; // Refresh 5 min before expiry

async function loadSavedTikTokToken() {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('oauth_tokens')
      .select('refresh_token, access_token, open_id, expires_at')
      .eq('provider', 'tiktok')
      .maybeSingle();
    if (error) {
      console.warn('[tiktok] oauth_tokens read error:', error.message);
      return { data: null, error: error.message };
    }
    return { data: data || null, error: null };
  } catch (err) {
    console.warn('[tiktok] supabase unavailable for token read:', err.message);
    return { data: null, error: err.message };
  }
}

async function saveTikTokToken({ refreshToken, accessToken, openId, expiresIn }) {
  try {
    const supabase = getSupabase();
    const expiresAt = expiresIn
      ? new Date(Date.now() + Number(expiresIn) * 1000).toISOString()
      : null;
    const { error } = await supabase.from('oauth_tokens').upsert(
      {
        provider: 'tiktok',
        refresh_token: refreshToken || '',
        access_token: accessToken || null,
        open_id: openId || null,
        expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'provider' }
    );
    if (error) {
      console.warn('[tiktok] oauth_tokens save error:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true, error: null };
  } catch (err) {
    console.warn('[tiktok] supabase unavailable for token save:', err.message);
    return { ok: false, error: err.message };
  }
}

async function requestTikTokRefresh(clientKey, clientSecret, refreshToken) {
  const res = await fetch(TIKTOK_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.access_token) {
    return { ok: true, data };
  }
  return {
    ok: false,
    error: data.error_description || data.error || `TikTok refresh failed (${res.status})`,
  };
}

export async function getTikTokAccessToken(forceRefresh = false) {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  const envRefreshToken = (process.env.TIKTOK_REFRESH_TOKEN || '').trim();

  if (clientKey && clientSecret) {
    const { data: saved, error: dbReadError } = await loadSavedTikTokToken();

    // 1. Reuse cached access_token if still valid (reduces unnecessary token rotations)
    if (!forceRefresh && saved?.access_token && saved?.expires_at) {
      const expMs = new Date(saved.expires_at).getTime();
      if (!Number.isNaN(expMs) && expMs - Date.now() > ACCESS_TOKEN_BUFFER_MS) {
        return saved.access_token;
      }
    }

    // 2. Try latest rotated refresh_token from Supabase first, then fall back to Vercel env var
    const candidates = [];
    if (saved?.refresh_token) candidates.push(saved.refresh_token.trim());
    if (envRefreshToken && !candidates.includes(envRefreshToken)) {
      candidates.push(envRefreshToken);
    }

    let lastError = 'TikTok refresh token missing';
    for (const candidateToken of candidates) {
      const result = await requestTikTokRefresh(clientKey, clientSecret, candidateToken);
      if (result.ok) {
        const d = result.data;
        const nextRefreshToken = (d.refresh_token || candidateToken).trim();
        await saveTikTokToken({
          refreshToken: nextRefreshToken,
          accessToken: d.access_token,
          openId: d.open_id || saved?.open_id || process.env.TIKTOK_OPEN_ID || null,
          expiresIn: d.expires_in,
        });
        return d.access_token;
      }
      lastError = result.error;
    }

    if (candidates.length > 0) {
      const diag = dbReadError
        ? ` [DB read error: ${dbReadError}]`
        : !saved
          ? ' [DB: no saved row in oauth_tokens]'
          : ` [DB row found, forceRefresh=${forceRefresh}]`;
      throw new Error(lastError + diag);
    }
  }

  return process.env.TIKTOK_ACCESS_TOKEN || '';
}

export async function getTikTokUserInfo(accessTokenOverride = '') {
  let token = accessTokenOverride || (await getTikTokAccessToken(false));
  if (!token) throw new Error('TikTok access token missing');

  const callApi = async (bearer) => {
    const res = await fetch(TIKTOK_USER_INFO_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${bearer}` },
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await callApi(token);
  if (res.status === 401 && !accessTokenOverride) {
    token = await getTikTokAccessToken(true);
    ({ res, data } = await callApi(token));
  }

  if (!res.ok || (data.error?.code && data.error.code !== 'ok')) {
    throw new Error(data.error?.message || `User info query failed (${res.status})`);
  }
  return data.data?.user || null;
}

export async function exchangeTikTokAuthCode(code, redirectUri) {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientKey || !clientSecret) {
    throw new Error('TikTok OAuth credentials missing');
  }

  const res = await fetch(TIKTOK_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code: String(code || '').trim(),
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `TikTok OAuth exchange failed (${res.status})`);
  }

  const saveRes = await saveTikTokToken({
    refreshToken: (data.refresh_token || '').trim(),
    accessToken: data.access_token,
    openId: data.open_id || null,
    expiresIn: data.expires_in,
  });
  if (!saveRes.ok) {
    throw new Error(`TikTok OAuth OK, but Supabase oauth_tokens save failed: ${saveRes.error}`);
  }

  const user = await getTikTokUserInfo(data.access_token).catch(() => null);
  return {
    access_token: data.access_token,
    open_id: data.open_id || null,
    scope: data.scope || '',
    expires_in: data.expires_in || null,
    user,
  };
}

export async function queryTikTokCreatorInfo(accessTokenOverride = '') {
  let token = accessTokenOverride || (await getTikTokAccessToken(false));
  if (!token) throw new Error('TikTok access token missing');

  const callApi = async (bearer) => {
    const res = await fetch(TIKTOK_CREATOR_INFO_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await callApi(token);
  if (res.status === 401 && !accessTokenOverride) {
    token = await getTikTokAccessToken(true);
    ({ res, data } = await callApi(token));
  }

  if (!res.ok || data.error?.code !== 'ok' || !data.data) {
    throw new Error(data.error?.message || `Creator info query failed (${res.status})`);
  }
  return data.data;
}

export async function fetchTikTokPublishStatus(publishId) {
  let token = await getTikTokAccessToken(false);
  if (!token) throw new Error('TikTok access token missing');

  const callApi = async (bearer) => {
    const res = await fetch(TIKTOK_PUBLISH_STATUS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await callApi(token);
  if (res.status === 401) {
    token = await getTikTokAccessToken(true);
    ({ res, data } = await callApi(token));
  }

  if (!res.ok || data.error?.code !== 'ok' || !data.data) {
    throw new Error(data.error?.message || `Publish status query failed (${res.status})`);
  }
  return data.data;
}

export async function publishTikTok(post) {
  let token = '';
  try {
    token = await getTikTokAccessToken(false);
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

  const tt = post.tiktok || {};
  const title = [tt.caption, tt.tags].filter(Boolean).join(' ').slice(0, 2200);
  const privacy = tt.privacy || 'SELF_ONLY';
  const useDirectPost =
    tt.post_mode === 'direct' ||
    (tt.post_mode !== 'inbox' && privacy !== 'SELF_ONLY');

  // FILE_UPLOAD requires NO domain verification on TikTok Developer Portal
  const endpoint = useDirectPost
    ? 'https://open.tiktokapis.com/v2/post/publish/video/init/'
    : 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';

  const sourceInfo = {
    source: 'FILE_UPLOAD',
    video_size: videoSize,
    chunk_size: CHUNK_SIZE,
    total_chunk_count: totalChunkCount,
  };

  const initBody = useDirectPost
    ? {
        post_info: {
          title,
          privacy_level: privacy,
          disable_comment: tt.allow_comment === false,
          disable_duet: tt.allow_duet === false,
          disable_stitch: tt.allow_stitch === false,
          brand_organic_toggle: !!tt.brand_organic,
          brand_content_toggle: !!tt.brand_content,
        },
        source_info: sourceInfo,
      }
    : { source_info: sourceInfo };

  const callInit = async (bearer) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(initBody),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res: initRes, data: initData } = await callInit(token);
  // Retry once with force-refreshed token if cached access_token was revoked early
  if (initRes.status === 401) {
    try {
      token = await getTikTokAccessToken(true);
      ({ res: initRes, data: initData } = await callInit(token));
    } catch (err) {
      return { ok: false, error: err.message || 'TikTok token re-refresh failed' };
    }
  }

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

  return {
    ok: true,
    id: initData.data.publish_id,
    mode: useDirectPost ? `direct:${privacy}` : 'inbox',
    transfer: 'FILE_UPLOAD',
  };
}