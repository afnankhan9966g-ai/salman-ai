-- Run this once in Supabase: SQL Editor, New query, paste, Run.
-- It creates the table that stores each person's chats and makes sure people can only see their own.

create table if not exists public.chats (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.chats enable row level security;

create policy "read own chats" on public.chats
  for select using (auth.uid() = user_id);

create policy "add own chats" on public.chats
  for insert with check (auth.uid() = user_id);

create policy "change own chats" on public.chats
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "delete own chats" on public.chats
  for delete using (auth.uid() = user_id);
