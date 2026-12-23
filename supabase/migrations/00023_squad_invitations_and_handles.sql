-- ============================================================================
-- StudentOS — Bidirectional Squad Invitations & Public Handles
--
-- Supports four privacy-first (handle + stats only — never real name or email)
-- invitation flows:
--   1. Scanning a QR code (Squad Invite QR or Personal Profile QR)
--   2. Sharing your profile link (/u/<handle>)
--   3. Sharing your profile card (Web Share API / clipboard fallback)
--   4. Sharing your QR code as a branded PNG image
--
-- Idempotent.
-- ============================================================================

-- ── 1. Personal public handle on profiles ───────────────────────────────────

alter table public.profiles
  add column if not exists handle text;

alter table public.profiles
  drop constraint if exists profiles_handle_format;

alter table public.profiles
  add constraint profiles_handle_format
  check (handle is null or handle ~ '^[A-Za-z0-9_]{3,20}$');

create unique index if not exists profiles_handle_lower_idx
  on public.profiles (lower(handle))
  where handle is not null;

create or replace function public.set_profile_handle(p_handle text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_handle text;
  v_squad  uuid;
begin
  if v_user is null then
    raise exception 'Sign in to set your handle.' using errcode = '42501';
  end if;

  v_handle := public.squad_check_handle(p_handle);

  -- Serialize handle claims for this user and guard against case-insensitive collisions.
  perform 1 from public.profiles p where p.id = v_user for update;

  if exists (
    select 1 from public.profiles p
     where p.id <> v_user
       and p.handle is not null
       and lower(p.handle) = lower(v_handle)
  ) then
    raise exception 'That handle is already taken. Try another one.' using errcode = '22023';
  end if;

  begin
    update public.profiles set handle = v_handle where id = v_user;
  exception when unique_violation then
    raise exception 'That handle is already taken. Try another one.' using errcode = '22023';
  end;

  -- Keep squad handle in sync when no teammate already uses it.
  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;
  if v_squad is not null and not exists (
    select 1 from public.squad_members m
     where m.squad_id = v_squad
       and m.user_id <> v_user
       and lower(m.handle) = lower(v_handle)
  ) then
    update public.squad_members set handle = v_handle where user_id = v_user;
  end if;

  return v_handle;
end;
$$;

revoke all on function public.set_profile_handle(text) from public;
revoke all on function public.set_profile_handle(text) from anon;
grant execute on function public.set_profile_handle(text) to authenticated;

-- ── 2. Direct squad invitations table (locked behind RPCs) ──────────────────

create table if not exists public.squad_invitations (
  id              uuid primary key default gen_random_uuid(),
  squad_id        uuid not null references public.squads(id) on delete cascade,
  inviter_user_id uuid not null references auth.users(id) on delete cascade,
  inviter_handle  text not null,
  invitee_user_id uuid not null references auth.users(id) on delete cascade,
  invitee_handle  text not null,
  status          text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at      timestamptz not null default now(),
  responded_at    timestamptz
);

create unique index if not exists squad_invitations_pending_unique_idx
  on public.squad_invitations (squad_id, invitee_user_id)
  where status = 'pending';

create index if not exists squad_invitations_invitee_status_idx
  on public.squad_invitations (invitee_user_id, status, created_at desc);

create index if not exists squad_invitations_squad_status_idx
  on public.squad_invitations (squad_id, status, created_at desc);

create index if not exists squad_invitations_inviter_created_idx
  on public.squad_invitations (inviter_user_id, created_at desc);

alter table public.squad_invitations enable row level security;
revoke all on public.squad_invitations from anon, authenticated;

-- ── 3. Privacy-safe public preview RPCs (ZERO PII) ──────────────────────────

create or replace function public.public_profile_by_handle(p_handle text)
returns table (
  handle     text,
  level      integer,
  streak     integer,
  in_squad   boolean,
  squad_name text,
  is_me      boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.handle,
         p.level,
         public.effective_streak(p.id),
         (s.id is not null),
         s.name,
         (auth.uid() is not null and p.id = auth.uid())
    from public.profiles p
    left join public.squad_members m on m.user_id = p.id
    left join public.squads s on s.id = m.squad_id
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_handle, '')))
   limit 1;
$$;

revoke all on function public.public_profile_by_handle(text) from public;
grant execute on function public.public_profile_by_handle(text) to anon, authenticated;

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

  if v_inviter.id is null then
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

-- ── 4. Direct invitation lifecycle RPCs ─────────────────────────────────────

create or replace function public.send_squad_invite(p_target_handle text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user      uuid := auth.uid();
  v_sender    public.squad_members%rowtype;
  v_squad     public.squads%rowtype;
  v_target    public.profiles%rowtype;
  v_count     integer;
  v_invite_id uuid;
  v_prefs     jsonb;
begin
  if v_user is null then
    raise exception 'Sign in to invite a friend.' using errcode = '42501';
  end if;

  -- Serialize sender's daily rate limit check.
  perform 1 from public.profiles p where p.id = v_user for update;

  if (
    select count(*) from public.squad_invitations i
     where i.inviter_user_id = v_user
       and i.created_at > now() - interval '24 hours'
  ) >= 10 then
    raise exception 'You''ve sent too many invites today. Try again tomorrow.' using errcode = '22023';
  end if;

  select * into v_sender from public.squad_members m where m.user_id = v_user;
  if not found then
    raise exception 'You''re not in a squad.' using errcode = '22023';
  end if;

  select * into v_squad from public.squads s where s.id = v_sender.squad_id for update;
  select count(*)::integer into v_count
    from public.squad_members m
   where m.squad_id = v_squad.id;
  if v_count >= 6 then
    raise exception 'That squad is full (6 of 6).' using errcode = 'SQ001';
  end if;

  select * into v_target
    from public.profiles p
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_target_handle, '')));
  if not found then
    raise exception 'No student has that handle. Double-check it and try again.' using errcode = '22023';
  end if;

  if v_target.id = v_user then
    raise exception 'You can''t invite yourself.' using errcode = '22023';
  end if;

  if exists (select 1 from public.squad_members m where m.user_id = v_target.id) then
    raise exception 'They''re already in a squad.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.squad_invitations i
     where i.squad_id = v_squad.id
       and i.invitee_user_id = v_target.id
       and i.status = 'pending'
  ) then
    raise exception 'An invite to @% is already waiting.', v_target.handle using errcode = '22023';
  end if;

  insert into public.squad_invitations (
    squad_id, inviter_user_id, inviter_handle, invitee_user_id, invitee_handle, status
  ) values (
    v_squad.id, v_user, v_sender.handle, v_target.id, v_target.handle, 'pending'
  )
  returning id into v_invite_id;

  select p.notification_prefs into v_prefs from public.profiles p where p.id = v_target.id;
  if coalesce((v_prefs ->> 'squads')::boolean, true) then
    insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
    values (
      v_target.id,
      'squad',
      v_sender.handle || ' invited you to ' || v_squad.name,
      'Open Squads to accept or decline the invitation.',
      '/app/squad',
      now()
    );
  end if;

  return v_invite_id;
end;
$$;

revoke all on function public.send_squad_invite(text) from public;
revoke all on function public.send_squad_invite(text) from anon;
grant execute on function public.send_squad_invite(text) to authenticated;

create or replace function public.my_squad_invitations()
returns table (
  id             uuid,
  direction      text,
  squad_name     text,
  inviter_handle text,
  invitee_handle text,
  member_count   integer,
  is_full        boolean,
  created_at     timestamptz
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
    raise exception 'Sign in to view invitations.' using errcode = '42501';
  end if;

  select m.squad_id into v_squad from public.squad_members m where m.user_id = v_user;

  return query
    select i.id,
           'incoming'::text as direction,
           s.name as squad_name,
           i.inviter_handle,
           i.invitee_handle,
           (select count(*)::integer from public.squad_members m where m.squad_id = i.squad_id) as member_count,
           (select count(*) from public.squad_members m where m.squad_id = i.squad_id) >= 6 as is_full,
           i.created_at
      from public.squad_invitations i
      join public.squads s on s.id = i.squad_id
     where i.invitee_user_id = v_user
       and i.status = 'pending'
    union all
    select i.id,
           'outgoing'::text as direction,
           s.name as squad_name,
           i.inviter_handle,
           i.invitee_handle,
           (select count(*)::integer from public.squad_members m where m.squad_id = i.squad_id) as member_count,
           (select count(*) from public.squad_members m where m.squad_id = i.squad_id) >= 6 as is_full,
           i.created_at
      from public.squad_invitations i
      join public.squads s on s.id = i.squad_id
     where v_squad is not null
       and i.squad_id = v_squad
       and i.status = 'pending'
     order by created_at desc;
end;
$$;

revoke all on function public.my_squad_invitations() from public;
revoke all on function public.my_squad_invitations() from anon;
grant execute on function public.my_squad_invitations() to authenticated;

create or replace function public.respond_squad_invite(
  p_invite_id uuid,
  p_action    text,
  p_handle    text default null
)
returns table (squad_id uuid, name text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user           uuid := auth.uid();
  v_invite         public.squad_invitations%rowtype;
  v_squad          public.squads%rowtype;
  v_profile_handle text;
  v_handle         text;
begin
  if v_user is null then
    raise exception 'Sign in to respond to an invitation.' using errcode = '42501';
  end if;

  if p_action not in ('accept', 'decline') then
    raise exception 'Choose accept or decline.' using errcode = '22023';
  end if;

  select * into v_invite
    from public.squad_invitations i
   where i.id = p_invite_id
     and i.invitee_user_id = v_user
     and i.status = 'pending'
     for update;
  if not found then
    raise exception 'That invitation is no longer available.' using errcode = '22023';
  end if;

  if p_action = 'decline' then
    update public.squad_invitations
       set status = 'declined', responded_at = now()
     where id = v_invite.id;
    return;
  end if;

  if exists (select 1 from public.squad_members m where m.user_id = v_user) then
    raise exception 'You''re already in a squad. Leave it before joining another.' using errcode = '22023';
  end if;

  select * into v_squad from public.squads s where s.id = v_invite.squad_id for update;
  if not found then
    raise exception 'That invitation is no longer available.' using errcode = '22023';
  end if;

  select p.handle into v_profile_handle from public.profiles p where p.id = v_user;
  v_handle := public.squad_check_handle(coalesce(nullif(btrim(coalesce(p_handle, '')), ''), v_profile_handle));

  if exists (
    select 1 from public.squad_members m
     where m.squad_id = v_squad.id
       and lower(m.handle) = lower(v_handle)
  ) then
    raise exception 'Someone in that squad already goes by "%". Pick another handle.', v_handle using errcode = '22023';
  end if;

  insert into public.squad_members (squad_id, user_id, handle, role)
  values (v_squad.id, v_user, v_handle, 'member');

  update public.squad_invitations
     set status = 'accepted', responded_at = now()
   where id = v_invite.id;

  update public.squad_invitations
     set status = 'declined', responded_at = now()
   where invitee_user_id = v_user
     and id <> v_invite.id
     and status = 'pending';

  return query select v_squad.id, v_squad.name;
end;
$$;

revoke all on function public.respond_squad_invite(uuid, text, text) from public;
revoke all on function public.respond_squad_invite(uuid, text, text) from anon;
grant execute on function public.respond_squad_invite(uuid, text, text) to authenticated;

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

  if v_invite.inviter_user_id <> v_user and (v_member.id is null or v_member.role <> 'owner') then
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
