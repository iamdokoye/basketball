-- Add physical measurements and scouting attribute overrides to players.
alter table public.players
  add column if not exists height_cm int check (height_cm is null or height_cm between 120 and 240),
  add column if not exists weight_kg numeric(5,1) check (weight_kg is null or weight_kg between 35 and 220),
  add column if not exists attributes jsonb;

-- Seed Daniel Okoye's physicals and scouting profile (6'3" = 191 cm, 90 kg).
update public.players
set
  height_cm = 191,
  weight_kg = 90.0,
  attributes = jsonb_strip_nulls(coalesce(attributes, '{}'::jsonb) || '{
    "longRange": 5.5,
    "midRange": 7.0,
    "layups": 8.0,
    "handles": 7.2,
    "blocks": 6.2,
    "perimDef": 7.2,
    "agility": 7.2,
    "jump": 6.0
  }'::jsonb)
where lower(name) = 'daniel okoye';
