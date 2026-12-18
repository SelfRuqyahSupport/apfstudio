# 2DFStudio অটো-শিডিউলার সেটআপ গাইড (`apfstudio.vercel.app`)

এই প্যাকেজটি তোমার `SelfRuqyahSupport/apfstudio` GitHub রিপোতে কপি করলেই `https://apfstudio.vercel.app/scheduler` চালু হয়ে যাবে।

## ১. GitHub ও Vercel-এ আপলোড
তোমার বর্তমান `index.html` (2DFStudio v9.0) অক্ষত রেখে রিপোতে এই ফাইলগুলো যোগ করো:
- `scheduler.html`
- `vercel.json`
- `package.json`
- `api/` ফোল্ডার
- `lib/` ফোল্ডার

ডিপ্লয় শেষ হলে:
- স্টুডিও: `https://apfstudio.vercel.app/`
- শিডিউলার: `https://apfstudio.vercel.app/scheduler`

## ২. Supabase সেটআপ (ফ্রি ডাটাবেস + অরিজিনাল MP4 স্টোরেজ)
1. একটি ফ্রি Supabase প্রজেক্ট তৈরি করো।
2. SQL Editor-এ `supabase_schema.sql` রান করো।
3. Storage-এ `apfstudio-media` নামে একটি **Public** bucket তৈরি করো (যাতে FB/IG/TikTok সরাসরি অরিজিনাল 1080×1920 MP4 আনকম্প্রেসড অবস্থায় নিতে পারে)।

## ৩. Vercel Environment Variables
`.env.example` দেখে Vercel Dashboard → **Settings → Environment Variables**-এ কীগুলো বসাও:
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `CRON_SECRET`, `ADMIN_PIN`
- Facebook (`Alorpothik`): `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`
- Instagram (`Alor Dastan`): `IG_USER_ID`, `IG_ACCESS_TOKEN`
- YouTube (`Alor Dastan`): `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`
- TikTok (`Alor Dastan`): `TIKTOK_ACCESS_TOKEN`

## ৪. ZIP অটো-ফিলাপ ব্যবহারের নিয়ম
প্রতিটি পর্বের `.zip` প্যাকে নিচের ফাইলগুলো রাখলেই শিডিউলারে ড্রপ করার সাথে সাথে সব ঘর অটো-ফিলাপ হবে:
- `metadata.json` (৪ প্ল্যাটফর্মের আলাদা ক্যাপশন, ডেসক্রিপশন, ট্যাগ, সময়)
- `captions.txt` (ফ্যালব্যাক)
- `intro.png` / `intro.jpeg` (YouTube Thumbnail ও Instagram Cover)
- `video.mp4` (ঐচ্ছিক — না থাকলে আলাদাভাবে ড্রপ করা যাবে)

## ৫. ফ্রি (Vercel Hobby) প্ল্যানে অটো-পোস্ট চালু রাখার নিয়ম
Vercel ফ্রি প্ল্যানে দিনে ১ বারের বেশি Built-in Cron চলে না। তাই `vercel.json` থেকে Cron সরিয়ে ফ্রি **cron-job.org** ব্যবহার করো:
- URL: `https://apfstudio.vercel.app/api/cron/publish`
- Schedule: প্রতি **৫ মিনিট** পরপর
- Request Header: `Authorization: Bearer <তোমার CRON_SECRET>`

এতে প্রতি প্ল্যাটফর্মের আলাদা সময় (`fbTime`, `ytTime`, `ttTime`, `igTime`) ঠিকমতো চেক হবে, আর Instagram রিলস ২-ধাপে (`container_id` সেভ করে) টাইমআউট ছাড়াই পাবলিশ হবে।
