-- Upgrade scouting profiles with optional wingspan (defaults to height in app logic)
-- and 3v3 pickup role (handler | wing | big | versatile).
alter table public.players
  add column if not exists wingspan_cm int check (wingspan_cm is null or wingspan_cm between 120 and 255),
  add column if not exists role_3v3 text check (role_3v3 is null or role_3v3 in ('handler', 'wing', 'big', 'versatile'));
