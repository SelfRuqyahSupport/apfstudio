const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v21.0';

export async function publishFacebookReel(post) {
  const pageId = process.env.FB_PAGE_ID;
  const token = process.env.FB_PAGE_ACCESS_TOKEN;
  if (!pageId || !token) return { skipped: true, ok: false, error: 'FB credentials missing' };
  if (!post.video_url) return { ok: false, error: 'Missing original video_url' };

  const description = [post.facebook?.caption, post.facebook?.tags].filter(Boolean).join('\n\n');

  // Step 1: Initialize Reels upload session
  const startRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_phase: 'start', access_token: token }),
  });
  const startData = await startRes.json();
  if (!startRes.ok || !startData.video_id) {
    return { ok: false, error: startData.error?.message || 'FB start failed' };
  }

  // Step 2: Pull untouched original MP4 directly via file_url (capture detailed error body)
  const uploadRes = await fetch(`https://rupload.facebook.com/video-upload/${GRAPH_VERSION}/${startData.video_id}`, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${token}`,
      file_url: post.video_url,
    },
  });
  const uploadText = await uploadRes.text();
  if (!uploadRes.ok) {
    let detail = uploadText;
    try {
      const parsed = JSON.parse(uploadText);
      detail = parsed.error?.message || parsed.debug_info?.message || uploadText;
    } catch {}
    return { ok: false, error: `FB file_url upload failed (${uploadRes.status}): ${String(detail).slice(0, 300)}` };
  }

  // Step 3: Finish & publish Reel
  const finishRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      access_token: token,
      video_id: startData.video_id,
      upload_phase: 'finish',
      video_state: 'PUBLISHED',
      description,
    }),
  });
  const finishData = await finishRes.json();
  return finishRes.ok
    ? { ok: true, id: startData.video_id, data: finishData }
    : { ok: false, error: finishData.error?.message || 'FB finish failed' };
}
