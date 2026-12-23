-- ============================================================================
-- StudentOS — Expanded Social: Squad Live Co-Focus Presence & Nudges
--
-- Decouples Squads from 00017_quests.sql via user_week_window(), adds opt-out
-- live focus presence columns on squad_members, adds rate-limited template
-- squad_nudges (zero free-text, zero XP), updates squad_board(), and closes
-- the join_squad() failure-count TOCTOU race.
--
-- Idempotent.
-- ============================================================================

-- ── 1. Standalone Monday–Sunday week window (replaces dependency on quests) ─

create or replace function public.user_week_window(p_user_id uuid)
returns table (week_start date, starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz     text;
  v_today  date;
  v_monday date;
begin
  select coalesce(nullif(p.timezone, ''), 'UTC') into v_tz
    from public.profiles p where p.id = p_user_id;
  v_tz := coalesce(v_tz, 'UTC');
  begin
    v_today := (now() at time zone v_tz)::date;
  exception when others then
    v_tz := 'UTC';
    v_today := (now() at time zone 'UTC')::date;
  end;
  v_monday := v_today - (extract(isodow from v_today)::integer - 1);
  return query select
    v_monday,
    (v_monday::timestamp at time zone v_tz),
    ((v_monday + 7)::timestamp at time zone v_tz);
end;
$$;

revoke all on function public.user_week_window(uuid) from public;
revoke all on function public.user_week_window(uuid) from anon;
revoke all on function public.user_week_window(uuid) from authenticated;

create or replace function public.squad_week_xp(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(l.amount), 0)::integer
    from public.xp_ledger l, public.user_week_window(p_user_id) w
   where l.user_id = p_user_id and l.created_at >= w.starts_at and l.created_at < w.ends_at;
$$;

revoke all on function public.squad_week_xp(uuid) from public;
revoke all on function public.squad_week_xp(uuid) from anon;
revoke all on function public.squad_week_xp(uuid) from authenticated;

-- ── 2. Live co-focus columns on squad_members ───────────────────────────────

alter table public.squad_members
  add column if not exists focus_mode       text check (focus_mode in ('pomodoro', 'deep_work')),
  add column if not exists focus_started_at timestamptz,
  add column if not exists focus_ends_at    timestamptz,
  add column if not exists focus_updated_at timestamptz;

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
  v_user uuid := auth.uid();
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

  update public.squad_members
     set focus_mode = p_mode,
         focus_started_at = coalesce(p_started_at, now()),
         focus_ends_at = p_ends_at,
         focus_updated_at = now()
   where user_id = v_user;
end;
$$;

revoke all on function public.set_squad_focus_status(text, timestamptz, timestamptz) from public;
revoke all on function public.set_squad_focus_status(text, timestamptz, timestamptz) from anon;
grant execute on function public.set_squad_focus_status(text, timestamptz, timestamptz) to authenticated;

-- ── 3. Rate-limited template squad nudges (zero free-text, zero XP) ─────────

create table if not exists public.squad_nudges (
  id                uuid primary key default gen_random_uuid(),
  squad_id          uuid not null references public.squads(id) on delete cascade,
  sender_user_id    uuid not null references auth.users(id) on delete cascade,
  sender_handle     text not null,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  recipient_handle  text not null,
  kind              text not null check (kind in ('cheer', 'focus_invite', 'streak_nudge')),
  created_at        timestamptz not null default now()
);

create index if not exists squad_nudges_squad_created_idx
  on public.squad_nudges (squad_id, created_at desc);

create index if not exists squad_nudges_sender_rate_idx
  on public.squad_nudges (sender_user_id, created_at desc);

alter table public.squad_nudges enable row level security;
revoke all on public.squad_nudges from anon, authenticated;

create or replace function public.send_squad_nudge(p_target_handle text, p_kind text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user     uuid := auth.uid();
  v_sender   public.squad_members%rowtype;
  v_target   public.squad_members%rowtype;
  v_prefs    jsonb;
  v_title    text;
  v_body     text;
begin
  if v_user is null then
    raise exception 'Sign in to nudge your squad.' using errcode = '42501';
  end if;

  if p_kind not in ('cheer', 'focus_invite', 'streak_nudge') then
    raise exception 'Pick a valid nudge.' using errcode = '22023';
  end if;

  -- Serialize sender's rate limit checks.
  perform 1 from public.profiles p where p.id = v_user for update;

  select * into v_sender from public.squad_members m where m.user_id = v_user;
  if not found then
    raise exception 'You''re not in a squad.' using errcode = '22023';
  end if;

  select * into v_target
    from public.squad_members m
   where m.squad_id = v_sender.squad_id
     and lower(m.handle) = lower(btrim(coalesce(p_target_handle, '')));
  if not found then
    raise exception 'Nobody in your squad goes by that handle.' using errcode = '22023';
  end if;

  if v_target.user_id = v_user then
    raise exception 'You can''t nudge yourself.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.squad_nudges n
     where n.sender_user_id = v_user
       and n.recipient_user_id = v_target.user_id
       and n.created_at > now() - interval '4 hours'
  ) then
    raise exception 'You already nudged them recently. Try again in a few hours.' using errcode = '22023';
  end if;

  if (
    select count(*) from public.squad_nudges n
     where n.sender_user_id = v_user
       and n.created_at > now() - interval '24 hours'
  ) >= 6 then
    raise exception 'You''ve sent all your nudges for today. Save the rest for tomorrow.' using errcode = '22023';
  end if;

  insert into public.squad_nudges (
    squad_id, sender_user_id, sender_handle, recipient_user_id, recipient_handle, kind
  ) values (
    v_sender.squad_id, v_user, v_sender.handle, v_target.user_id, v_target.handle, p_kind
  );

  select p.notification_prefs into v_prefs from public.profiles p where p.id = v_target.user_id;
  if coalesce((v_prefs ->> 'squads')::boolean, true) then
    v_title := case p_kind
      when 'cheer' then v_sender.handle || ' cheered you on'
      when 'focus_invite' then v_sender.handle || ' invited you to focus'
      else v_sender.handle || ' sent a streak nudge'
    end;
    v_body := case p_kind
      when 'cheer' then 'Keep showing up — your squad sees the work.'
      when 'focus_invite' then 'Jump into a Pomodoro or deep work session together.'
      else 'Log a quick habit or focus block to keep today''s streak alive.'
    end;
    insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
    values (v_target.user_id, 'squad', v_title, v_body, '/app/squad', now());
  end if;
end;
$$;

revoke all on function public.send_squad_nudge(text, text) from public;
revoke all on function public.send_squad_nudge(text, text) from anon;
grant execute on function public.send_squad_nudge(text, text) to authenticated;

create or replace function public.squad_activity_feed(p_limit integer default 15)
returns table (
  id               uuid,
  sender_handle    text,
  recipient_handle text,
  kind             text,
  created_at       timestamptz,
  is_from_me       boolean,
  is_for_me        boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user  uuid := auth.uid();
  v_squad uuid;
  v_limit integer := least(50, greatest(1, coalesce(p_limit, 15)));
begin
  if v_user is null then
    raise exception 'Sign in to see squad activity.' using errcode = '42501';
  end if;
  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;
  if v_squad is null then
    return;
  end if;
  return query
    select n.id, n.sender_handle, n.recipient_handle, n.kind, n.created_at,
           n.sender_user_id = v_user, n.recipient_user_id = v_user
      from public.squad_nudges n
     where n.squad_id = v_squad
     order by n.created_at desc
     limit v_limit;
end;
$$;

revoke all on function public.squad_activity_feed(integer) from public;
revoke all on function public.squad_activity_feed(integer) from anon;
grant execute on function public.squad_activity_feed(integer) to authenticated;

-- ── 4. Updated squad_board() with live co-focus (drops quests_claimed) ──────

-- DROP required because RETURNS TABLE columns changed.
drop function if exists public.squad_board();

create or replace function public.squad_board()
returns table (
  handle           text,
  is_me            boolean,
  role             text,
  weekly_xp        integer,
  streak           integer,
  focus_mode       text,
  focus_started_at timestamptz,
  focus_ends_at    timestamptz,
  is_focusing      boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user  uuid := auth.uid();
  v_squad uuid;
begin
  if v_user is null then
    raise exception 'Sign in to see your squad.' using errcode = '42501';
  end if;
  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;
  if v_squad is null then
    return;
  end if;
  return query
    select m.handle,
           m.user_id = v_user,
           m.role,
           public.squad_week_xp(m.user_id),
           public.effective_streak(m.user_id),
           case
             when m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_mode
             else null
           end,
           case
             when m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_started_at
             else null
           end,
           case
             when m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_ends_at
             else null
           end,
           (
             m.focus_mode is not null
             and m.focus_updated_at > now() - interval '2 minutes'
             and (m.focus_ends_at is null or m.focus_ends_at > now())
           )
      from public.squad_members m
     where m.squad_id = v_squad
     order by 4 desc, lower(m.handle);
end;
$$;

revoke all on function public.squad_board() from public;
revoke all on function public.squad_board() from anon;
grant execute on function public.squad_board() to authenticated;

-- ── 5. Harden join_squad() against failure-count TOCTOU race ────────────────

create or replace function public.join_squad(p_code text, p_handle text)
returns table (joined boolean, squad_id uuid, name text, message text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_code   text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_handle text;
  v_squad  public.squads%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to join a squad.' using errcode = '42501';
  end if;

  -- Lock caller profile row so concurrent guesses serialize on the 10/hour cap.
  perform 1 from public.profiles p where p.id = v_user for update;

  delete from public.squad_join_failures f where f.user_id = v_user and f.at < now() - interval '1 day';
  if (select count(*) from public.squad_join_failures f
       where f.user_id = v_user and f.at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many wrong codes. Try again in an hour.' using errcode = '22023';
  end if;

  if exists (select 1 from public.squad_members m where m.user_id = v_user) then
    raise exception 'You''re already in a squad. Leave it before joining another.' using errcode = '22023';
  end if;
  v_handle := public.squad_check_handle(p_handle);

  select * into v_squad from public.squads s where s.join_code = v_code for update;
  if not found then
    insert into public.squad_join_failures (user_id) values (v_user);
    return query select false, null::uuid, null::text, 'No squad has that code. Check it with whoever sent it.'::text;
    return;
  end if;

  if exists (select 1 from public.squad_members m
              where m.squad_id = v_squad.id and lower(m.handle) = lower(v_handle)) then
    raise exception 'Someone in that squad already goes by "%". Pick another handle.', v_handle using errcode = '22023';
  end if;

  insert into public.squad_members (squad_id, user_id, handle, role) values (v_squad.id, v_user, v_handle, 'member');

  return query select true, v_squad.id, v_squad.name, null::text;
end;
$$;

revoke all on function public.join_squad(text, text) from public;
revoke all on function public.join_squad(text, text) from anon;
grant execute on function public.join_squad(text, text) to authenticated;
