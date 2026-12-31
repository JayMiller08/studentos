-- ============================================================================
-- StudentOS — Fix Focus Session Logging & Squad Presence Updates
--
-- 1. Re-applies all active objects from 00021_core_security_and_pivot_decouple
--    that were skipped on databases where version 00021 was previously taken
--    by an older migration (`00021_feature_switches`), most critically:
--      - `public.log_focus_session(...)` (fixing HTTP 404 on focus logging)
--      - `public.canonical_activity_source(...)`, `activity_happened(...)`,
--        and hardened `record_activity(...)`
--      - `habit_completed` streak advancement (`xp_rewards.advances_streak`)
--      - `profiles.timezone_updated_at`, `guard_profile_progress()`,
--        `sync_profile_email()`, and missing indexes
--    Preserves `badge_earned()` from 00025_hidden_achievements (24 badges).
-- 2. Fixes `set_squad_focus_status()`, `preview_squad_invite()`, and
--    `cancel_squad_invite()` where `squad_members` (whose PK is
--    `(squad_id, user_id)` with no `id` column) was referenced by `.id`.
--
-- Idempotent.
-- ============================================================================

-- ── 1. Search path & profile integrity (from 00021) ─────────────────────────

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name, timezone)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(nullif(new.raw_user_meta_data ->> 'timezone', ''), 'UTC')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_profile_email() from public;
revoke all on function public.sync_profile_email() from anon;
revoke all on function public.sync_profile_email() from authenticated;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
revoke execute on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles
  add column if not exists timezone_updated_at timestamptz;

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert
  with check (auth.uid() = id and role = 'student' and plan = 'free');

create or replace function public.guard_profile_progress()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role             := 'student';
    new.plan             := 'free';
    new.xp               := 0;
    new.level            := 1;
    new.current_streak   := 0;
    new.longest_streak   := 0;
    new.last_active_date := null;
    new.streak_freezes   := 1;
    new.timezone         := case
      when exists (select 1 from pg_timezone_names where name = coalesce(nullif(new.timezone, ''), 'UTC'))
        then coalesce(nullif(new.timezone, ''), 'UTC')
      else 'UTC'
    end;
    new.timezone_updated_at := null;
    return new;
  end if;

  if new.xp               is distinct from old.xp
  or new.level            is distinct from old.level
  or new.current_streak   is distinct from old.current_streak
  or new.longest_streak   is distinct from old.longest_streak
  or new.last_active_date is distinct from old.last_active_date
  or new.streak_freezes   is distinct from old.streak_freezes then
    raise exception 'XP and streaks can''t be edited. They grow as you focus and build habits.'
      using errcode = 'XP001',
            hint = 'They change only through record_activity and unlock_badge.';
  end if;

  if new.email is distinct from old.email then
    raise exception 'Email can only be changed through account authentication.'
      using errcode = '42501';
  end if;

  if new.timezone is distinct from old.timezone then
    if not exists (select 1 from pg_timezone_names where name = new.timezone) then
      raise exception 'Unknown timezone "%". Pick a valid IANA timezone.', new.timezone
        using errcode = '22023';
    end if;
    if old.timezone_updated_at is not null
       and old.timezone_updated_at > now() - interval '7 days' then
      raise exception 'Timezone can only be changed once every 7 days.'
        using errcode = '22023';
    end if;
    new.timezone_updated_at := now();
  else
    new.timezone_updated_at := old.timezone_updated_at;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_guard_progress on public.profiles;
create trigger profiles_guard_progress
  before insert or update on public.profiles
  for each row execute function public.guard_profile_progress();

-- ── 2. Canonical XP idempotency, rolling 24h cap & habit streaks ────────────

update public.xp_rewards
   set advances_streak = true
 where event = 'habit_completed';

create or replace function public.canonical_activity_source(p_event text, p_source_id text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_id   uuid;
  v_date date;
  v_part text;
begin
  if p_source_id is null or length(p_source_id) not between 1 and 128 then
    return null;
  end if;

  if p_event = 'habit_completed' then
    if p_source_id !~ '^[0-9a-fA-F-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return null;
    end if;
    begin
      v_id   := split_part(p_source_id, ':', 1)::uuid;
      v_date := split_part(p_source_id, ':', 2)::date;
    exception when others then
      return null;
    end;
    v_part := lower(v_id::text) || ':' || to_char(v_date, 'YYYY-MM-DD');
    if lower(p_source_id) <> v_part then
      return null;
    end if;
    return v_part;
  end if;

  if p_source_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return null;
  end if;
  begin
    v_id := p_source_id::uuid;
  exception when others then
    return null;
  end;
  return lower(v_id::text);
end;
$$;

revoke all on function public.canonical_activity_source(text, text) from public;
revoke all on function public.canonical_activity_source(text, text) from anon;
revoke all on function public.canonical_activity_source(text, text) from authenticated;

create or replace function public.activity_happened(p_user_id uuid, p_event text, p_source_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_canonical text;
  v_id        uuid;
  v_date      date;
begin
  v_canonical := public.canonical_activity_source(p_event, p_source_id);
  if v_canonical is null then
    return false;
  end if;

  if p_event = 'habit_completed' then
    v_id   := split_part(v_canonical, ':', 1)::uuid;
    v_date := split_part(v_canonical, ':', 2)::date;
    return exists (
      select 1 from public.habit_logs l
       where l.user_id = p_user_id and l.habit_id = v_id and l.log_date = v_date
    );
  end if;

  v_id := v_canonical::uuid;
  return case p_event
    when 'study_session' then exists (
      select 1 from public.study_sessions s
       where s.id = v_id and s.user_id = p_user_id and s.minutes > 0)
    when 'pomodoro_completed' then exists (
      select 1 from public.pomodoro_sessions p
       where p.study_session_id = v_id and p.user_id = p_user_id
         and p.kind = 'focus' and p.completed)
    else false
  end;
end;
$$;

revoke all on function public.activity_happened(uuid, text, text) from public;
revoke all on function public.activity_happened(uuid, text, text) from anon;
revoke all on function public.activity_happened(uuid, text, text) from authenticated;

create or replace function public.record_activity(p_event text, p_source_id text)
returns table (
  awarded        integer,
  total_xp       integer,
  new_level      integer,
  streak         integer,
  best_streak    integer,
  freezes        integer,
  active_on      date,
  used_freeze    boolean,
  earned_freeze  boolean,
  streak_changed boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user       uuid := auth.uid();
  v_reward     public.xp_rewards%rowtype;
  v_canonical  text;
  v_paid_today integer;
  v_amount     integer;
  v_awarded    integer;
  v_total      integer;
  v_level      integer;
  v_streak     integer;
  v_best       integer;
  v_freezes    integer;
  v_active     date;
  v_used       boolean;
  v_earned     boolean;
  v_changed    boolean;
begin
  if v_user is null then
    raise exception 'Sign in to record activity.' using errcode = '42501';
  end if;

  if p_event not in ('pomodoro_completed', 'study_session', 'habit_completed') then
    raise exception 'Unknown activity "%".', p_event using errcode = '22023';
  end if;

  select * into v_reward from public.xp_rewards r where r.event = p_event;
  if not found then
    raise exception 'Unknown activity "%".', p_event using errcode = '22023';
  end if;

  v_canonical := public.canonical_activity_source(p_event, p_source_id);
  if v_canonical is null or not public.activity_happened(v_user, p_event, v_canonical) then
    raise exception 'There is nothing to record for that.' using errcode = '22023';
  end if;

  perform 1 from public.profiles p where p.id = v_user for update;
  if not found then
    raise exception 'Finish setting up your profile first.' using errcode = 'P0002';
  end if;

  select count(*) into v_paid_today
    from public.xp_ledger l
   where l.user_id = v_user
     and l.event = p_event
     and l.amount > 0
     and l.created_at >= now() - interval '24 hours';

  v_amount := case when v_paid_today >= v_reward.daily_cap then 0 else v_reward.amount end;

  select a.awarded, a.total_xp, a.new_level into v_awarded, v_total, v_level
    from public.award_xp(v_user, p_event, v_canonical, v_amount) a;

  if v_reward.advances_streak then
    select s.streak, s.best_streak, s.freezes, s.active_on, s.used_freeze, s.earned_freeze, s.changed
      into v_streak, v_best, v_freezes, v_active, v_used, v_earned, v_changed
      from public.touch_streak(v_user) s;
  end if;

  return query select v_awarded, v_total, v_level, v_streak, v_best, v_freezes, v_active,
    coalesce(v_used, false), coalesce(v_earned, false), coalesce(v_changed, false);
end;
$$;

revoke all on function public.record_activity(text, text) from public;
revoke all on function public.record_activity(text, text) from anon;
grant execute on function public.record_activity(text, text) to authenticated;

-- ── 3. Atomic focus session logging RPC ─────────────────────────────────────

create or replace function public.log_focus_session(
  p_started_at      timestamptz,
  p_minutes         integer,
  p_source          text,
  p_distractions    integer default 0,
  p_pomodoro_kind   text default null,
  p_planned_minutes integer default null,
  p_completed       boolean default null
)
returns setof public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user    uuid := auth.uid();
  v_session public.study_sessions%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to log a focus session.' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 720 then
    raise exception 'Session length must be between 1 and 720 minutes.' using errcode = '22023';
  end if;
  if p_source not in ('pomodoro', 'deep_work', 'manual') then
    raise exception 'Invalid focus source.' using errcode = '22023';
  end if;

  insert into public.study_sessions (
    user_id, started_at, ended_at, minutes, source, distractions
  ) values (
    v_user,
    coalesce(p_started_at, now()),
    now(),
    p_minutes,
    p_source,
    greatest(0, coalesce(p_distractions, 0))
  )
  returning * into v_session;

  if p_pomodoro_kind is not null then
    if p_pomodoro_kind not in ('focus', 'short_break', 'long_break') then
      raise exception 'Invalid pomodoro phase.' using errcode = '22023';
    end if;
    insert into public.pomodoro_sessions (
      user_id, study_session_id, kind, planned_minutes, actual_minutes, completed, started_at
    ) values (
      v_user,
      v_session.id,
      p_pomodoro_kind,
      greatest(1, coalesce(p_planned_minutes, p_minutes)),
      p_minutes,
      coalesce(p_completed, false),
      coalesce(p_started_at, now())
    );
  end if;

  return next v_session;
end;
$$;

revoke all on function public.log_focus_session(timestamptz, integer, text, integer, text, integer, boolean) from public;
revoke all on function public.log_focus_session(timestamptz, integer, text, integer, text, integer, boolean) from anon;
grant execute on function public.log_focus_session(timestamptz, integer, text, integer, text, integer, boolean) to authenticated;

-- ── 4. Missing indexes (from 00021) ─────────────────────────────────────────

create index if not exists pomodoro_sessions_study_session_idx
  on public.pomodoro_sessions (study_session_id, user_id);

create index if not exists squads_created_by_idx
  on public.squads (created_by);

create index if not exists notifications_dedupe_idx
  on public.notifications (user_id, kind, action_url, created_at desc);

-- ── 5. Fix squad_members.user_id references (no `id` column on squad_members)

create or replace function public.set_squad_focus_status(
  p_mode       text default null,
  p_started_at timestamptz default null,
  p_ends_at    timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user             uuid := auth.uid();
  v_member           public.squad_members%rowtype;
  v_caller_prefs     jsonb;
  v_squad_name       text;
  v_started_at       timestamptz;
  v_was_active       boolean;
  v_same_session     boolean;
  v_cooldown_elapsed boolean;
  v_should_notify    boolean;
  v_mode_label       text;
  v_mate             record;
begin
  if v_user is null then
    raise exception 'Sign in to update focus status.' using errcode = '42501';
  end if;

  if p_mode is null then
    update public.squad_members
       set focus_mode = null,
           focus_started_at = null,
           focus_ends_at = null,
           focus_updated_at = null
     where user_id = v_user;
    return;
  end if;

  if p_mode not in ('pomodoro', 'deep_work') then
    raise exception 'Invalid focus mode.' using errcode = '22023';
  end if;

  select * into v_member
    from public.squad_members m
   where m.user_id = v_user
   for update;

  if not found then
    return;
  end if;

  select p.notification_prefs into v_caller_prefs
    from public.profiles p
   where p.id = v_user;

  if not coalesce((v_caller_prefs ->> 'share_focus_status')::boolean, true) then
    update public.squad_members
       set focus_mode = null,
           focus_started_at = null,
           focus_ends_at = null,
           focus_updated_at = null
     where user_id = v_user;
    return;
  end if;

  v_started_at := coalesce(p_started_at, now());
  v_was_active :=
    v_member.focus_mode is not null
    and v_member.focus_updated_at > now() - interval '2 minutes'
    and (v_member.focus_ends_at is null or v_member.focus_ends_at > now());
  v_same_session :=
    v_was_active
    and v_member.focus_mode = p_mode
    and v_member.focus_started_at is not distinct from v_started_at;
  v_cooldown_elapsed :=
    v_member.focus_notified_at is null
    or v_member.focus_notified_at < now() - interval '15 minutes';
  v_should_notify := (not v_same_session) and v_cooldown_elapsed;

  update public.squad_members
     set focus_mode = p_mode,
         focus_started_at = v_started_at,
         focus_ends_at = p_ends_at,
         focus_updated_at = now(),
         focus_notified_at = case when v_should_notify then now() else v_member.focus_notified_at end
   where user_id = v_user;

  if v_should_notify then
    select s.name into v_squad_name from public.squads s where s.id = v_member.squad_id;
    v_mode_label := case p_mode
      when 'deep_work' then 'deep work'
      else 'a Pomodoro'
    end;

    for v_mate in
      select m.user_id
        from public.squad_members m
       where m.squad_id = v_member.squad_id
         and m.user_id <> v_user
    loop
      perform public.notify_user_squad(
        v_mate.user_id,
        '@' || v_member.handle || ' started ' || v_mode_label,
        'Join them in Focus Center to co-focus with ' || coalesce(v_squad_name, 'your squad') || '.',
        '/app/focus'
      );
    end loop;
  end if;
end;
$$;

revoke all on function public.set_squad_focus_status(text, timestamptz, timestamptz) from public;
revoke all on function public.set_squad_focus_status(text, timestamptz, timestamptz) from anon;
grant execute on function public.set_squad_focus_status(text, timestamptz, timestamptz) to authenticated;

create or replace function public.preview_squad_invite(
  p_code           text,
  p_inviter_handle text default null
)
returns table (
  squad_name     text,
  member_count   integer,
  max_members    integer,
  is_full        boolean,
  inviter_handle text,
  inviter_level  integer,
  inviter_streak integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_code    text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_squad   public.squads%rowtype;
  v_count   integer;
  v_inviter public.squad_members%rowtype;
  v_level   integer := 1;
  v_streak  integer := 0;
begin
  if length(v_code) <> 8 then
    return;
  end if;

  select * into v_squad from public.squads s where s.join_code = v_code;
  if not found then
    return;
  end if;

  select count(*)::integer into v_count
    from public.squad_members m
   where m.squad_id = v_squad.id;

  if nullif(btrim(coalesce(p_inviter_handle, '')), '') is not null then
    select * into v_inviter
      from public.squad_members m
     where m.squad_id = v_squad.id
       and lower(m.handle) = lower(btrim(p_inviter_handle))
     limit 1;
  end if;

  if v_inviter.user_id is null then
    select * into v_inviter
      from public.squad_members m
     where m.squad_id = v_squad.id
     order by case when m.role = 'owner' then 0 else 1 end, m.joined_at asc
     limit 1;
  end if;

  if v_inviter.user_id is not null then
    select p.level into v_level from public.profiles p where p.id = v_inviter.user_id;
    v_streak := public.effective_streak(v_inviter.user_id);
  end if;

  return query select
    v_squad.name,
    v_count,
    6,
    v_count >= 6,
    v_inviter.handle,
    coalesce(v_level, 1),
    coalesce(v_streak, 0);
end;
$$;

revoke all on function public.preview_squad_invite(text, text) from public;
grant execute on function public.preview_squad_invite(text, text) to anon, authenticated;

create or replace function public.cancel_squad_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_invite public.squad_invitations%rowtype;
  v_member public.squad_members%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to cancel an invitation.' using errcode = '42501';
  end if;

  select * into v_invite
    from public.squad_invitations i
   where i.id = p_invite_id
     and i.status = 'pending'
     for update;
  if not found then
    raise exception 'That invitation is no longer available.' using errcode = '22023';
  end if;

  select * into v_member
    from public.squad_members m
   where m.squad_id = v_invite.squad_id
     and m.user_id = v_user;

  if v_invite.inviter_user_id <> v_user and (v_member.user_id is null or v_member.role <> 'owner') then
    raise exception 'Only the squad''s owner can do that.' using errcode = '22023';
  end if;

  update public.squad_invitations
     set status = 'cancelled', responded_at = now()
   where id = v_invite.id;
end;
$$;

revoke all on function public.cancel_squad_invite(uuid) from public;
revoke all on function public.cancel_squad_invite(uuid) from anon;
grant execute on function public.cancel_squad_invite(uuid) to authenticated;
