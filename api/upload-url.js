import { getSupabase, getBucketName } from '../lib/supabase.js';
import { requireAdmin } from '../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requireAdmin(req, res)) return;
  try {
    const { fileName = 'upload.mp4', kind = 'video' } = req.body || {};
    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectPath = `${kind}/${Date.now()}_${safeName}`;
    const supabase = getSupabase();
    const bucket = getBucketName();

    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(objectPath);

    if (error) return res.status(500).json({ error: error.message });

    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return res.status(200).json({
      signedUrl: data.signedUrl,
      token: data.token,
      path: objectPath,
      publicUrl: pub.publicUrl,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create signed upload URL' });
  }
}
