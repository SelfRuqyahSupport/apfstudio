import { hasDatabase, getBucketName } from '../lib/supabase.js';
import { isPinRequired } from '../lib/auth.js';

export default async function handler(req, res) {
  const dbReady = hasDatabase();
  return res.status(200).json({
    ok: true,
    database_ready: dbReady,
    storage_ready: dbReady && Boolean(getBucketName()),
    admin_pin_required: isPinRequired(),
    platforms: {
      facebook: Boolean(process.env.FB_PAGE_ID && process.env.FB_PAGE_ACCESS_TOKEN),
      instagram: Boolean(process.env.IG_USER_ID && (process.env.IG_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN)),
      youtube: Boolean(process.env.YT_CLIENT_ID && process.env.YT_CLIENT_SECRET && process.env.YT_REFRESH_TOKEN),
      tiktok: Boolean(process.env.TIKTOK_ACCESS_TOKEN),
    },
  });
}
