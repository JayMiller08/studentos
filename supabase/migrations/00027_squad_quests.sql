-- ============================================================================
-- StudentOS — Squad Quests (weekly rotating co-op goals)
--
-- Three weekly co-op quests per squad (Monday 00:00 UTC–Sunday), rotating
-- deterministically across three pools:
--
--   slot 0  focus_minutes   collective focus time from `study_sessions`
--   slot 1  active_days     collective active study days from `xp_ledger`
--   slot 2  weekly_xp       collective XP earned (excluding quest bonuses)
--
-- Targets scale by `greatest(3, member_count)` so forming squads cannot
-- solo-farm rewards while 3–6 person squads remain equally balanced.
--
-- Progress is never written by clients; it is aggregated on demand from
-- server-trusted rows. Rewards are paid once per member per week through
-- `award_xp` (`event = 'squad_quest_claimed'`) and require at least 1 unit of
-- personal contribution during the week to prevent freeriding.
--
-- Completing all 3 weekly squad quests unlocks a +75 XP "3/3 Sweep" bonus.
--
-- Mirrored by src/lib/squad-quests.ts for demo mode and UI display;
-- src/lib/__tests__/squad-quests-sql.test.ts fails if the two drift.
--
-- Idempotent.
-- ============================================================================

-- ── 1. Catalogue ────────────────────────────────────────────────────────────

create table if not exists public.squad_quest_catalogue (
  id                text primary key,
  slot              integer not null check (slot between 0 and 2),
  ordinal           integer not null check (ordinal >= 0),
  title             text not null,
  description       text not null,
  metric            text not null check (metric in ('focus_minutes', 'active_days', 'weekly_xp')),
  per_member_target integer not null check (per_member_target > 0),
  reward            integer not null check (reward > 0)
);

alter table public.squad_quest_catalogue enable row level security;

drop policy if exists "squad_quest_catalogue_read" on public.squad_quest_catalogue;
create policy "squad_quest_catalogue_read" on public.squad_quest_catalogue
  for select using (auth.role() = 'authenticated');

revoke insert, update, delete on public.squad_quest_catalogue from anon, authenticated;

insert into public.squad_quest_catalogue
  (id, slot, ordinal, title, description, metric, per_member_target, reward)
values
  ('squad-focus-60',  0, 0, 'Focus sprint',     'Log collective focus time across the squad this week.',               'focus_minutes',  60, 60),
  ('squad-focus-90',  0, 1, 'Deep focus push',  'Stack focused study minutes together all week.',                      'focus_minutes',  90, 75),
  ('squad-focus-120', 0, 2, 'Focus marathon',   'Reach 2 hours of focus time per member as a squad.',                  'focus_minutes', 120, 90),
  ('squad-days-3',    1, 0, 'Show up together', 'Keep squad streaks alive across active study days this week.',        'active_days',     3, 60),
  ('squad-days-4',    1, 1, 'Consistency crew', 'Build collective study days together before Monday resets.',          'active_days',     4, 80),
  ('squad-xp-100',    2, 0, 'Point rally',      'Earn combined squad XP from focus, habits, and study sessions.',      'weekly_xp',     100, 50),
  ('squad-xp-150',    2, 1, 'Momentum surge',   'Push your squad weekly XP total over the line together.',             'weekly_xp',     150, 65),
  ('squad-xp-200',    2, 2, 'Squad overdrive',  'Rack up squad focus points and XP as a team this week.',              'weekly_xp',     200, 80),
  ('squad-xp-250',    2, 3, 'Peak week',        'Hit a big collective XP milestone before Sunday night.',              'weekly_xp',     250, 95)
on conflict (id) do update
  set slot              = excluded.slot,
      ordinal           = excluded.ordinal,
      title             = excluded.title,
      description       = excluded.description,
      metric            = excluded.metric,
      per_member_target = excluded.per_member_target,
      reward            = excluded.reward;

-- ── 2. Rotation & member contribution helpers (private) ─────────────────────

create or replace function public.squad_quest_rotation(p_slot integer, p_week_index integer)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when count(*) = 0 then 0
    else ((p_week_index % count(*)::integer) + count(*)::integer) % count(*)::integer
  end
  from public.squad_quest_catalogue q
  where q.slot = p_slot
$$;

revoke all on function public.squad_quest_rotation(integer, integer) from public;
revoke all on function public.squad_quest_rotation(integer, integer) from anon;
revoke all on function public.squad_quest_rotation(integer, integer) from authenticated;

create or replace function public.squad_member_quest_contribution(
  p_user_id uuid,
  p_metric  text,
  p_from    timestamptz,
  p_to      timestamptz
)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(case p_metric
    when 'focus_minutes' then (
      select coalesce(sum(greatest(s.minutes, 0)), 0)::integer
        from public.study_sessions s
       where s.user_id = p_user_id
         and s.started_at >= p_from
         and s.started_at < p_to
    )
    when 'active_days' then (
      select count(distinct (l.created_at at time zone coalesce(nullif(p.timezone, ''), 'UTC'))::date)::integer
        from public.xp_ledger l
        join public.profiles p on p.id = l.user_id
       where l.user_id = p_user_id
         and l.event not in ('quest_claimed', 'squad_quest_claimed', 'badge_unlocked')
         and l.created_at >= p_from
         and l.created_at < p_to
    )
    when 'weekly_xp' then (
      select coalesce(sum(l.amount), 0)::integer
        from public.xp_ledger l
       where l.user_id = p_user_id
         and l.event not in ('quest_claimed', 'squad_quest_claimed')
         and l.created_at >= p_from
         and l.created_at < p_to
    )
    else 0
  end, 0)
$$;

revoke all on function public.squad_member_quest_contribution(uuid, text, timestamptz, timestamptz) from public;
revoke all on function public.squad_member_quest_contribution(uuid, text, timestamptz, timestamptz) from anon;
revoke all on function public.squad_member_quest_contribution(uuid, text, timestamptz, timestamptz) from authenticated;

-- ── 3. Squad quests board ───────────────────────────────────────────────────

create or replace function public.squad_quests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user         uuid := auth.uid();
  v_squad        uuid;
  v_member_count integer;
  v_scale        integer;
  v_week         record;
  v_week_index   integer;
  v_quests       jsonb := '[]'::jsonb;
  v_completed    integer := 0;
  v_any_contrib  boolean := false;
  v_sweep_claimed boolean := false;
  v_q            record;
  v_progress     integer;
  v_target       integer;
  v_my_contrib   integer;
  v_claimed      boolean;
  v_contributors jsonb;
begin
  if v_user is null then
    raise exception 'Sign in to view squad quests.' using errcode = '42501';
  end if;

  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;
  if v_squad is null then
    raise exception 'You''re not in a squad.' using errcode = '22023';
  end if;

  select count(*)::integer into v_member_count
    from public.squad_members m
   where m.squad_id = v_squad;

  v_scale := greatest(3, v_member_count);
  select * into v_week from public.user_week_window(v_user);
  v_week_index := greatest(0, (v_week.week_start - date '2024-01-01') / 7);

  for v_q in
    select q.*
      from public.squad_quest_catalogue q
     where q.ordinal = public.squad_quest_rotation(q.slot, v_week_index)
     order by q.slot
  loop
    v_target := v_q.per_member_target * v_scale;

    with member_rows as (
      select
        m.handle,
        m.user_id = v_user as is_me,
        public.squad_member_quest_contribution(m.user_id, v_q.metric, v_week.starts_at, v_week.ends_at) as amount
      from public.squad_members m
      where m.squad_id = v_squad
    )
    select
      coalesce(sum(amount), 0)::integer,
      coalesce(max(case when is_me then amount else 0 end), 0)::integer,
      coalesce(
        jsonb_agg(
          jsonb_build_object('handle', handle, 'amount', amount, 'isMe', is_me)
          order by amount desc, lower(handle) asc
        ),
        '[]'::jsonb
      )
    into v_progress, v_my_contrib, v_contributors
    from member_rows;

    if v_progress >= v_target then
      v_completed := v_completed + 1;
    end if;
    if v_my_contrib > 0 then
      v_any_contrib := true;
    end if;

    select exists (
      select 1 from public.xp_ledger l
       where l.user_id = v_user
         and l.event = 'squad_quest_claimed'
         and l.source_id = v_week.week_start::text || ':' || v_q.id
    ) into v_claimed;

    v_quests := v_quests || jsonb_build_array(
      jsonb_build_object(
        'id', v_q.id,
        'slot', v_q.slot,
        'title', v_q.title,
        'description', v_q.description,
        'metric', v_q.metric,
        'perMemberTarget', v_q.per_member_target,
        'target', v_target,
        'reward', v_q.reward,
        'progress', v_progress,
        'myContribution', v_my_contrib,
        'claimed', v_claimed,
        'contributors', v_contributors
      )
    );
  end loop;

  select exists (
    select 1 from public.xp_ledger l
     where l.user_id = v_user
       and l.event = 'squad_quest_claimed'
       and l.source_id = v_week.week_start::text || ':squad-sweep'
  ) into v_sweep_claimed;

  return jsonb_build_object(
    'weekStart', v_week.week_start::text,
    'memberCount', v_member_count,
    'scaleCount', v_scale,
    'quests', v_quests,
    'sweep', jsonb_build_object(
      'id', 'squad-sweep',
      'completedCount', v_completed,
      'totalQuests', 3,
      'reward', 75,
      'canClaim', (v_completed >= 3 and v_any_contrib and not v_sweep_claimed),
      'hasContributed', v_any_contrib,
      'claimed', v_sweep_claimed
    )
  );
end;
$$;

revoke all on function public.squad_quests() from public;
revoke all on function public.squad_quests() from anon;
grant execute on function public.squad_quests() to authenticated;

-- ── 4. Claim a completed squad quest (or 3/3 sweep bonus) ───────────────────

create or replace function public.claim_squad_quest(p_quest_id text)
returns table (claimed boolean, awarded integer, total_xp integer, new_level integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user         uuid := auth.uid();
  v_squad        uuid;
  v_member_count integer;
  v_scale        integer;
  v_week         record;
  v_week_index   integer;
  v_quest        public.squad_quest_catalogue%rowtype;
  v_q            record;
  v_progress     integer;
  v_target       integer;
  v_my_contrib   integer;
  v_completed    integer := 0;
  v_any_contrib  boolean := false;
  v_reward       integer;
  v_awarded      integer;
  v_total        integer;
  v_level        integer;
begin
  if v_user is null then
    raise exception 'Sign in to claim squad quests.' using errcode = '42501';
  end if;

  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;
  if v_squad is null then
    raise exception 'You''re not in a squad.' using errcode = '22023';
  end if;

  select count(*)::integer into v_member_count
    from public.squad_members m
   where m.squad_id = v_squad;
  v_scale := greatest(3, v_member_count);

  select * into v_week from public.user_week_window(v_user);
  v_week_index := greatest(0, (v_week.week_start - date '2024-01-01') / 7);

  if p_quest_id = 'squad-sweep' then
    for v_q in
      select q.*
        from public.squad_quest_catalogue q
       where q.ordinal = public.squad_quest_rotation(q.slot, v_week_index)
    loop
      v_target := v_q.per_member_target * v_scale;
      select
        coalesce(sum(public.squad_member_quest_contribution(m.user_id, v_q.metric, v_week.starts_at, v_week.ends_at)), 0)::integer,
        coalesce(max(case when m.user_id = v_user then public.squad_member_quest_contribution(m.user_id, v_q.metric, v_week.starts_at, v_week.ends_at) else 0 end), 0)::integer
      into v_progress, v_my_contrib
      from public.squad_members m
      where m.squad_id = v_squad;

      if v_progress >= v_target then
        v_completed := v_completed + 1;
      end if;
      if v_my_contrib > 0 then
        v_any_contrib := true;
      end if;
    end loop;

    if v_completed < 3 then
      raise exception 'Complete all 3 squad quests this week to unlock the sweep bonus.' using errcode = '22023';
    end if;
    if not v_any_contrib then
      raise exception 'Log at least one focus session or study activity this week to claim squad rewards.' using errcode = '22023';
    end if;

    v_reward := 75;
  else
    select * into v_quest from public.squad_quest_catalogue q where q.id = p_quest_id;
    if not found then
      raise exception 'Unknown squad quest.' using errcode = '22023';
    end if;
    if v_quest.ordinal is distinct from public.squad_quest_rotation(v_quest.slot, v_week_index) then
      raise exception 'That quest is not on this week''s board.' using errcode = '22023';
    end if;

    v_target := v_quest.per_member_target * v_scale;
    select
      coalesce(sum(public.squad_member_quest_contribution(m.user_id, v_quest.metric, v_week.starts_at, v_week.ends_at)), 0)::integer,
      coalesce(max(case when m.user_id = v_user then public.squad_member_quest_contribution(m.user_id, v_quest.metric, v_week.starts_at, v_week.ends_at) else 0 end), 0)::integer
    into v_progress, v_my_contrib
    from public.squad_members m
    where m.squad_id = v_squad;

    if v_progress < v_target then
      raise exception 'Your squad has not reached this goal yet.' using errcode = '22023';
    end if;
    if v_my_contrib <= 0 then
      raise exception 'Log at least one focus session or study activity this week to claim squad rewards.' using errcode = '22023';
    end if;

    v_reward := v_quest.reward;
  end if;

  select a.awarded, a.total_xp, a.new_level into v_awarded, v_total, v_level
    from public.award_xp(
      v_user,
      'squad_quest_claimed',
      v_week.week_start::text || ':' || p_quest_id,
      v_reward
    ) a;

  return query select v_awarded > 0, v_awarded, v_total, v_level;
end;
$$;

revoke all on function public.claim_squad_quest(text) from public;
revoke all on function public.claim_squad_quest(text) from anon;
grant execute on function public.claim_squad_quest(text) to authenticated;
