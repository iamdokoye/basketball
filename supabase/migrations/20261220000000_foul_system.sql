-- FIBA Foul System: technical fouls (TECH).
--  * Technical fouls are stored as 'TECH' events alongside personal fouls ('FOUL').
--  * Under FIBA rules, a player's technical foul counts toward both their 2-tech ejection limit
--    and their 5-foul limit, as well as the team's 5-foul quarter bonus count.
-- Run once in the Supabase SQL Editor.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'MAKE2', 'MISS2', 'MAKE3', 'MISS3', 'MAKE_FT', 'MISS_FT',
  'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TOV', 'FOUL', 'TECH', 'DEFL', 'OOB', 'ZONE',
  'SUB_IN', 'SUB_OUT',
  'PAUSE', 'RESUME', 'TIMEOUT', 'POSS'
));
