export async function publishTikTok(post) {
  const token = process.env.TIKTOK_ACCESS_TOKEN;
  if (!token) return { skipped: true, reason: 'TikTok access token missing' };
  if (!post.video_url) return { ok: false, error: 'Missing original video_url' };

  const title = [post.tiktok?.caption, post.tiktok?.tags].filter(Boolean).join(' ').slice(0, 2200);
  const privacy = post.tiktok?.privacy || 'SELF_ONLY';

  // Uses PULL_FROM_URL so TikTok fetches your untouched original MP4 directly
  const endpoint = privacy === 'PUBLIC_TO_EVERYONE'
    ? 'https://open.tiktokapis.com/v2/post/publish/video/init/'
    : 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';

  const body = privacy === 'PUBLIC_TO_EVERYONE'
    ? {
        post_info: {
          title,
          privacy_level: 'PUBLIC_TO_EVERYONE',
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false,
        },
        source_info: {
          source: 'PULL_FROM_URL',
          video_url: post.video_url,
        },
      }
    : {
        source_info: {
          source: 'PULL_FROM_URL',
          video_url: post.video_url,
        },
      };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.error?.code !== 'ok') {
    return { ok: false, error: data.error?.message || `TikTok error (${res.status})`, raw: data };
  }
  return { ok: true, id: data.data?.publish_id, mode: privacy };
}
