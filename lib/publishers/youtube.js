export async function getYouTubeAccessToken() {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.YT_CLIENT_ID || '',
      client_secret: process.env.YT_CLIENT_SECRET || '',
      refresh_token: process.env.YT_REFRESH_TOKEN || '',
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(data.error_description || 'YT OAuth token failed');
  return data.access_token;
}

export async function publishYouTubeShort(post) {
  if (!process.env.YT_CLIENT_ID || !process.env.YT_CLIENT_SECRET || !process.env.YT_REFRESH_TOKEN) {
    return { skipped: true, ok: false, error: 'YouTube OAuth credentials missing' };
  }
  if (!post.video_url) return { ok: false, error: 'Missing original video_url' };

  const accessToken = await getYouTubeAccessToken();
  const videoRes = await fetch(post.video_url);
  if (!videoRes.ok || !videoRes.body) {
    return { ok: false, error: 'Failed to stream original MP4 from storage' };
  }

  const contentLengthHeader = videoRes.headers.get('content-length');
  const contentType = videoRes.headers.get('content-type') || 'video/mp4';

  const metadata = {
    snippet: {
      title: (post.youtube?.title || post.title || 'Untitled Short').slice(0, 100),
      description: post.youtube?.description || '',
      tags: Array.isArray(post.youtube?.tags) ? post.youtube.tags : [],
      categoryId: String(post.youtube?.categoryId || '27'),
    },
    status: {
      privacyStatus: post.youtube?.privacy || 'private',
      selfDeclaredMadeForKids: false,
    },
  };

  const initHeaders = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': contentType,
  };
  if (contentLengthHeader) {
    initHeaders['X-Upload-Content-Length'] = contentLengthHeader;
  }

  // Step 1: Initialize resumable upload session
  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: initHeaders,
      body: JSON.stringify(metadata),
    }
  );
  const uploadUrl = initRes.headers.get('location');
  if (!initRes.ok || !uploadUrl) {
    const errTxt = await initRes.text();
    return { ok: false, error: `YT init failed: ${errTxt}` };
  }

  // Step 2: Stream untouched MP4 directly without buffering whole file in RAM
  const putHeaders = { 'Content-Type': contentType };
  if (contentLengthHeader) putHeaders['Content-Length'] = contentLengthHeader;

  const upRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: putHeaders,
    body: videoRes.body,
    duplex: 'half',
  });
  const upData = await upRes.json();
  if (!upRes.ok || !upData.id) {
    return { ok: false, error: upData.error?.message || 'YT upload failed' };
  }

  // Step 3: Optional custom thumbnail (non-fatal, logs status/error)
  let thumbAdded = false;
  let thumbError = null;
  if (post.thumb_url) {
    try {
      const thRes = await fetch(post.thumb_url);
      if (thRes.ok) {
        const thType = thRes.headers.get('content-type') || 'image/jpeg';
        const thBuf = await thRes.arrayBuffer();
        const setRes = await fetch(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(upData.id)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': thType,
              'Content-Length': String(thBuf.byteLength),
            },
            body: thBuf,
          }
        );
        const setData = await setRes.json().catch(() => ({}));
        if (setRes.ok && setData.items) {
          thumbAdded = true;
        } else {
          thumbError = setData.error?.message || `HTTP ${setRes.status}`;
        }
      } else {
        thumbError = `Fetch thumb failed (${thRes.status})`;
      }
    } catch (err) {
      thumbError = err.message || 'YT thumbnail set failed';
    }
  }

  // Step 4: Optional Playlist insert (non-fatal if scope not yet updated)
  const playlistId = (post.youtube?.playlistId || '').trim();
  let playlistAdded = false;
  let playlistError = null;
  if (playlistId) {
    try {
      const plRes = await fetch(
        'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            snippet: {
              playlistId,
              resourceId: {
                kind: 'youtube#video',
                videoId: upData.id,
              },
            },
          }),
        }
      );
      const plData = await plRes.json().catch(() => ({}));
      if (plRes.ok && plData.id) {
        playlistAdded = true;
      } else {
        playlistError = plData.error?.message || `HTTP ${plRes.status}`;
      }
    } catch (err) {
      playlistError = err.message || 'Playlist insert failed';
    }
  }

  return {
    ok: true,
    id: upData.id,
    ...(post.thumb_url ? { thumbAdded, ...(thumbError ? { thumbError } : {}) } : {}),
    ...(playlistId ? { playlistId, playlistAdded, ...(playlistError ? { playlistError } : {}) } : {}),
  };
}