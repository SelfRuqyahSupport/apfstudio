# Cloudflare R2 আপগ্রেড গাইড (`apfstudio.vercel.app`)

তোমার ডাটাবেস **Supabase**-ই থাকবে, শুধু বড় ভিডিও (`50 MB+`) রাখার জন্য **Cloudflare R2** (মাসে ১০ GB ফ্রি, \$0 egress) যুক্ত হবে।

## ১. GitHub-এ মাত্র ৩টি ফাইল আপলোড করো
`SelfRuqyahSupport/apfstudio` রিপোতে আগের ফাইলগুলোর ওপর রিপ্লেস করো:
- `package.json`
- `api/upload-url.js`
- `api/health.js`

## ২. Cloudflare R2 সেটআপ
1. [dash.cloudflare.com](https://dash.cloudflare.com/) → **R2 Object Storage** → **`Create bucket`** → নাম দাও: `apfstudio-media`।
2. বাকেটের **Settings → Public access** → **`Allow Access`** (R2.dev সাবডোমেইন বা কাস্টম ডোমেইন) অন করে পাবলিক লিংক (`https://pub-xxxx.r2.dev`) কপি করো।
3. বাকেটের **Settings → CORS Policy**-তে এটি বসাও (যাতে ব্রাউজার সরাসরি আপলোড করতে পারে):
```json
[
  {
    "AllowedOrigins": ["https://apfstudio.vercel.app"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```
4. **R2 → Manage R2 API Tokens → Create API token** → Permission: **Object Read & Write** → `Access Key ID` ও `Secret Access Key` কপি করো।

## ৩. Vercel Environment Variables-এ এই ৫টি যোগ করো
| Key | Value |
| :--- | :--- |
| `R2_ACCOUNT_ID` | Cloudflare ড্যাশবোর্ডের Account ID |
| `R2_ACCESS_KEY_ID` | R2 API Access Key ID |
| `R2_SECRET_ACCESS_KEY` | R2 API Secret Access Key |
| `R2_BUCKET_NAME` | `apfstudio-media` |
| `R2_PUBLIC_URL` | `https://pub-xxxx.r2.dev` (শেষে `/` ছাড়া) |

এরপর **`Redeploy`** দাও। `https://apfstudio.vercel.app/api/health` খুললেই `"storage_provider": "cloudflare_r2"` দেখা যাবে!
