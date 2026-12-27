-- Pass tracking (PASS) + WebRTC multi-camera signaling for Streaming Mode.
-- Run once in the Supabase SQL Editor.
-- Until it is run:
--  * PASS events bundled with shots/assists are safely stripped so shots still save.
--  * Multi-phone WebRTC signaling falls back to single-instance server memory.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'MAKE2', 'MISS2', 'MAKE3', 'MISS3', 'MAKE_FT', 'MISS_FT',
  'OREB', 'DREB', 'AST', 'PASS', 'STL', 'BLK', 'TOV', 'FOUL', 'TECH', 'DEFL', 'OOB', 'ZONE',
  'SUB_IN', 'SUB_OUT',
  'PAUSE', 'RESUME', 'TIMEOUT', 'POSS'
));

create table if not exists public.camera_signals (
  id bigserial primary key,
  game_id bigint not null references public.games(id) on delete cascade,
  peer_id text not null,
  target_peer_id text,
  kind text not null check (kind in ('presence', 'offer', 'answer', 'ice', 'leave')),
  label text,
  payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists camera_signals_game_idx
  on public.camera_signals (game_id, created_at desc);

alter table public.camera_signals enable row level security;
