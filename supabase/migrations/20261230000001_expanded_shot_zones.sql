-- Expand shot zones on events to distinguish layups at the rim, normal paint,
-- top-of-key mid-range, and deep 3PT zones beyond the arc.
alter table public.events drop constraint if exists events_zone_check;
alter table public.events add constraint events_zone_check
  check (zone is null or zone in (
    'layup',
    'paint',
    'mid_left',
    'mid_top',
    'mid_right',
    'three_left',
    'three_top',
    'three_right',
    'deep_three_left',
    'deep_three_top',
    'deep_three_right'
  ));
