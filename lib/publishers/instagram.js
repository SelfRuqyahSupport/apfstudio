const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v21.0';

export async function publishInstagramReel(post, prevResult) {
  const igUserId = process.env.IG_USER_ID;
  const token = process.env.IG_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN;
  if (!igUserId || !token) return { skipped: true, ok: false, error: 'IG credentials missing' };
  if (!post.video_url) return { ok: false, error: 'Missing original video_url' };

  let containerId = prevResult?.container_id || null;

  // Step 1: Create IG container only if not already created in a prior cron tick
  if (!containerId) {
    const caption = [post.instagram?.caption, post.instagram?.tags].filter(Boolean).join('\n\n');
    const params = {
      media_type: 'REELS',
      video_url: post.video_url,
      caption,
      share_to_feed: true,
      access_token: token,
    };
    if (post.thumb_url) params.cover_url = post.thumb_url;

    const createRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const createData = await createRes.json();
    if (!createRes.ok || !createData.id) {
      return { ok: false, error: createData.error?.message || 'IG container failed' };
    }
    containerId = createData.id;
  }

  // Step 2: Single fast status check (never blocks/times out serverless function)
  const stRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`
  );
  const stData = await stRes.json();
  const statusCode = stData.status_code || 'IN_PROGRESS';

  if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
    return { ok: false, error: `IG container status: ${statusCode}`, container_id: containerId };
  }
  if (statusCode !== 'FINISHED') {
    // Next cron run will check this same container_id and publish once FINISHED
    return { ok: false, pending: true, status_code: statusCode, container_id: containerId };
  }

  // Step 3: Publish finished container
  const pubRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creation_id: containerId, access_token: token }),
  });
  const pubData = await pubRes.json();
  return pubRes.ok
    ? { ok: true, id: pubData.id, container_id: containerId }
    : { ok: false, error: pubData.error?.message || 'IG publish failed', container_id: containerId };
}
