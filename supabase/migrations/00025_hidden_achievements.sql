-- ============================================================================
-- StudentOS — Expanded Hidden (Secret) Achievements
--
-- Expands public.badges from 8 to 24 active badges (8 visible milestones +
-- 16 hidden secret achievements across Focus, Habits, Streaks/Levels, and
-- Social/Squads). All conditions are verified server-side in badge_earned()
-- using ONLY active tables.
--
-- Idempotent.
-- ============================================================================

alter table public.badges
  add column if not exists hidden boolean not null default false;

insert into public.badges (id, name, description, emoji, xp_reward, hidden) values
  -- Standard visible milestones (8)
  ('first-pomodoro',     'Deep Diver',        'Complete your first Pomodoro focus session',                        '🍅',   50, false),
  ('focus-10h',          'Focus Apprentice',  'Log 10 hours of focused work',                                      '⏱️',  150, false),
  ('focus-50h',          'Focus Master',      'Log 50 hours of focused work',                                      '🧠',  400, false),
  ('streak-7',           'One Week Wonder',   'Keep a 7-day streak alive',                                         '🔥',  200, false),
  ('streak-30',          'Unstoppable',       'Keep a 30-day streak alive',                                        '🌋',  600, false),
  ('habit-builder',      'Habit Builder',     'Complete habits 21 times',                                          '🌱',  200, false),
  ('level-5',            'Rising Star',       'Reach level 5',                                                     '⭐',    0, false),
  ('level-10',           'Legend',            'Reach level 10',                                                    '🏆',    0, false),
  -- Hidden secret achievements (16)
  ('night-owl',          'Midnight Scholar',  'Complete a 15+ min focus session between 11 PM and 5 AM',           '🦉',   75, true),
  ('early-riser',        'Dawn Patrol',       'Complete a 15+ min focus session between 5 AM and 8 AM',            '🌅',   75, true),
  ('deep-work-marathon', 'Flow State',        'Complete a single 90+ minute Deep Work session',                    '🏔️',  150, true),
  ('zero-distractions',  'Laser Locked',      'Complete 5 focus sessions (25+ min) with zero distractions',        '🧘',  100, true),
  ('pomodoro-hat-trick', 'Hat Trick',         'Finish 3 completed Pomodoro focus sessions in a single day',        '🎩',  100, true),
  ('focus-100h',         'Centurion',         'Log 100 hours of focused work',                                     '👑',  750, true),
  ('habit-architect',    'Routine Architect', 'Maintain 5 or more active habits at once',                          '🏗️',   75, true),
  ('habit-century',      'Century Club',      'Log 100 total habit check-ins',                                     '💯',  350, true),
  ('full-sweep',         'Clean Sweep',       'Complete 4 or more distinct habits in a single day',                '✨',  100, true),
  ('weekend-warrior',    'Weekend Warrior',   'Stay active on 4 or more weekend days',                             '🛡️',  125, true),
  ('streak-14',          'Fortnight Force',   'Keep a 14-day streak alive',                                        '⚡',  250, true),
  ('streak-100',         'Diamond Discipline','Keep a 100-day streak alive',                                       '💎', 1000, true),
  ('level-15',           'Ascended',          'Reach level 15',                                                    '🌌',    0, true),
  ('squad-founder',      'Team Player',       'Start or join an accountability squad',                             '🤝',   75, true),
  ('cheerleader',        'Hype Squad',        'Send 3 or more squad nudges or profile kudos to friends',           '📣',   75, true),
  ('crowd-favorite',     'Crowd Favorite',    'Receive 5 or more kudos reactions on your profile',                 '🌟',  100, true)
on conflict (id) do update
  set name        = excluded.name,
      description = excluded.description,
      emoji       = excluded.emoji,
      xp_reward   = excluded.xp_reward,
      hidden      = excluded.hidden;

create or replace function public.badge_earned(p_user_id uuid, p_badge_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text := 'UTC';
begin
  select coalesce(nullif(p.timezone, ''), 'UTC') into v_tz
    from public.profiles p where p.id = p_user_id;
  v_tz := coalesce(v_tz, 'UTC');
  begin
    perform (now() at time zone v_tz);
  exception when others then
    v_tz := 'UTC';
  end;

  return coalesce(case p_badge_id
    when 'first-pomodoro' then exists (
      select 1 from public.pomodoro_sessions p
       where p.user_id = p_user_id and p.kind = 'focus' and p.completed)
    when 'focus-10h' then (
      select coalesce(sum(s.minutes), 0) from public.study_sessions s where s.user_id = p_user_id) >= 600
    when 'focus-50h' then (
      select coalesce(sum(s.minutes), 0) from public.study_sessions s where s.user_id = p_user_id) >= 3000
    when 'focus-100h' then (
      select coalesce(sum(s.minutes), 0) from public.study_sessions s where s.user_id = p_user_id) >= 6000
    when 'night-owl' then exists (
      select 1 from public.study_sessions s
       where s.user_id = p_user_id
         and s.minutes >= 15
         and (extract(hour from (s.started_at at time zone v_tz)) >= 23
           or extract(hour from (s.started_at at time zone v_tz)) < 5))
    when 'early-riser' then exists (
      select 1 from public.study_sessions s
       where s.user_id = p_user_id
         and s.minutes >= 15
         and extract(hour from (s.started_at at time zone v_tz)) >= 5
         and extract(hour from (s.started_at at time zone v_tz)) < 8)
    when 'deep-work-marathon' then exists (
      select 1 from public.study_sessions s
       where s.user_id = p_user_id
         and s.source = 'deep_work'
         and s.minutes >= 90)
    when 'zero-distractions' then (
      select count(*) from public.study_sessions s
       where s.user_id = p_user_id
         and s.minutes >= 25
         and coalesce(s.distractions, 0) = 0) >= 5
    when 'pomodoro-hat-trick' then exists (
      select 1 from public.pomodoro_sessions p
       where p.user_id = p_user_id
         and p.kind = 'focus'
         and p.completed
       group by (p.started_at at time zone v_tz)::date
      having count(*) >= 3)
    when 'habit-builder' then (
      select count(*) from public.habit_logs l where l.user_id = p_user_id) >= 21
    when 'habit-architect' then (
      select count(*) from public.habits h
       where h.user_id = p_user_id and coalesce(h.archived, false) = false) >= 5
    when 'habit-century' then (
      select count(*) from public.habit_logs l where l.user_id = p_user_id) >= 100
    when 'full-sweep' then exists (
      select 1 from public.habit_logs l
       where l.user_id = p_user_id
       group by l.log_date
      having count(distinct l.habit_id) >= 4)
    when 'weekend-warrior' then (
      select count(distinct d.active_day) from (
        select (s.started_at at time zone v_tz)::date as active_day
          from public.study_sessions s
         where s.user_id = p_user_id and s.minutes > 0
        union
        select l.log_date as active_day
          from public.habit_logs l
         where l.user_id = p_user_id
      ) d
      where extract(isodow from d.active_day) in (6, 7)) >= 4
    when 'streak-7' then (
      select greatest(p.longest_streak, p.current_streak) from public.profiles p where p.id = p_user_id) >= 7
    when 'streak-14' then (
      select greatest(p.longest_streak, p.current_streak) from public.profiles p where p.id = p_user_id) >= 14
    when 'streak-30' then (
      select greatest(p.longest_streak, p.current_streak) from public.profiles p where p.id = p_user_id) >= 30
    when 'streak-100' then (
      select greatest(p.longest_streak, p.current_streak) from public.profiles p where p.id = p_user_id) >= 100
    when 'level-5' then (
      select p.level from public.profiles p where p.id = p_user_id) >= 5
    when 'level-10' then (
      select p.level from public.profiles p where p.id = p_user_id) >= 10
    when 'level-15' then (
      select p.level from public.profiles p where p.id = p_user_id) >= 15
    when 'squad-founder' then exists (
      select 1 from public.squad_members m where m.user_id = p_user_id)
    when 'cheerleader' then (
      (select count(*) from public.squad_nudges n where n.sender_user_id = p_user_id) +
      (select count(*) from public.profile_kudos k where k.sender_user_id = p_user_id)
    ) >= 3
    when 'crowd-favorite' then (
      select count(*) from public.profile_kudos k where k.recipient_user_id = p_user_id) >= 5
    else false
  end, false);
end;
$$;

revoke all on function public.badge_earned(uuid, text) from public;
revoke all on function public.badge_earned(uuid, text) from anon;
revoke all on function public.badge_earned(uuid, text) from authenticated;
