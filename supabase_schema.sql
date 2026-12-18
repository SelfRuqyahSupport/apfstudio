-- Run this once in Supabase SQL Editor
create table if not exists public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  status text not null default 'scheduled', -- scheduled | publishing | published | partial | failed
  schedule_at timestamptz not null,
  video_url text,
  thumb_url text,
  video_meta jsonb,
  facebook jsonb,
  youtube jsonb,
  tiktok jsonb,
  instagram jsonb,
  publish_results jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_scheduled_posts_due
  on public.scheduled_posts (status, schedule_at);

-- Also create a PUBLIC Storage bucket named: apfstudio-media
-- (So Meta Graph API & TikTok PULL_FROM_URL can fetch the exact original MP4 untouched)
