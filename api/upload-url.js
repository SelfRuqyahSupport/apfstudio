import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getSupabase, getBucketName } from '../lib/supabase.js';
import { requireAdmin } from '../lib/auth.js';

function hasR2() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME &&
    process.env.R2_PUBLIC_URL
  );
}

function getR2Client() {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!requireAdmin(req, res)) return;

  try {
    const {
      fileName = 'upload.mp4',
      contentType = 'video/mp4',
      kind = 'video',
    } = req.body || {};

    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectPath = `${kind}/${Date.now()}_${safeName}`;

    // Prefer Cloudflare R2 when env vars are set (10 GB free, no 50 MB file cap, zero egress)
    if (hasR2()) {
      const s3 = getR2Client();
      const command = new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: objectPath,
        ContentType: contentType,
      });
      const signedUrl = await getSignedUrl(s3, command, { expiresIn: 900 });
      const basePublic = process.env.R2_PUBLIC_URL.replace(/\/+$/, '');

      return res.status(200).json({
        provider: 'cloudflare_r2',
        signedUrl,
        path: objectPath,
        publicUrl: `${basePublic}/${objectPath}`,
      });
    }

    // Fallback: Supabase Storage
    const supabase = getSupabase();
    const bucket = getBucketName();
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(objectPath);

    if (error) return res.status(500).json({ error: error.message });

    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return res.status(200).json({
      provider: 'supabase',
      signedUrl: data.signedUrl,
      token: data.token,
      path: objectPath,
      publicUrl: pub.publicUrl,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to create signed upload URL' });
  }
}
