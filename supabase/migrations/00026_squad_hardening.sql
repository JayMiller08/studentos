-- ============================================================================
-- StudentOS — Squad Hardening: Opt-Out Focus Privacy & Handle Sync
--
-- Fixes two subtle bugs found during the end-to-end squad audit:
--   1. `squad_board()` now respects `profiles.notification_prefs.share_focus_status`
--      so turning off live focus sharing immediately hides focus mode on the board.
--   2. `create_squad()`, `join_squad()`, and `respond_squad_invite('accept')`
--      auto-claim `profiles.handle` when the caller has no public handle yet and
--      the chosen handle is globally available — so clickable `@handle` profile
--      links from Squad standings never 404.
--
-- Idempotent.
-- ============================================================================

-- ── 0. Ensure notifications.kind allows 'squad' and 'streak' ────────────────

alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('assignment_due', 'exam', 'habit', 'budget', 'study', 'streak', 'squad', 'achievement', 'system'));

-- ── 1. Private helper: safely claim profiles.handle if currently null ───────

create or replace function public.maybe_claim_profile_handle(p_user_id uuid, p_handle text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current text;
begin
  select p.handle into v_current
    from public.profiles p
   where p.id = p_user_id
   for update;

  if not found or v_current is not null then
    return;
  end if;

  if exists (
    select 1 from public.profiles p
     where p.id <> p_user_id
       and p.handle is not null
       and lower(p.handle) = lower(p_handle)
  ) then
    return;
  end if;

  begin
    update public.profiles
       set handle = p_handle
     where id = p_user_id
       and handle is null;
  exception when unique_violation then
    -- Another user raced to claim the same global handle; keep squad action intact.
    null;
  end;
end;
$$;

revoke all on function public.maybe_claim_profile_handle(uuid, text) from public;
revoke all on function public.maybe_claim_profile_handle(uuid, text) from anon;
revoke all on function public.maybe_claim_profile_handle(uuid, text) from authenticated;

-- ── 2. Enforce share_focus_status opt-out inside squad_board() ──────────────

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
             when coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
              and m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_mode
             else null
           end,
           case
             when coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
              and m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_started_at
             else null
           end,
           case
             when coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
              and m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
             then m.focus_ends_at
             else null
           end,
           (
             coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
             and m.focus_mode is not null
             and m.focus_updated_at > now() - interval '2 minutes'
             and (m.focus_ends_at is null or m.focus_ends_at > now())
           )
      from public.squad_members m
      left join public.profiles p on p.id = m.user_id
     where m.squad_id = v_squad
     order by 4 desc, lower(m.handle);
end;
$$;

revoke all on function public.squad_board() from public;
revoke all on function public.squad_board() from anon;
grant execute on function public.squad_board() to authenticated;

-- ── 3. Auto-claim profiles.handle in create_squad / join_squad / respond ────

create or replace function public.create_squad(p_name text, p_handle text)
returns table (squad_id uuid, join_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_name   text;
  v_handle text;
  v_code   text;
  v_squad  uuid;
begin
  if v_user is null then
    raise exception 'Sign in to start a squad.' using errcode = '42501';
  end if;
  if exists (select 1 from public.squad_members m where m.user_id = v_user) then
    raise exception 'You''re already in a squad. Leave it before starting another.' using errcode = '22023';
  end if;
  v_name := public.squad_check_name(p_name);
  v_handle := public.squad_check_handle(p_handle);
  v_code := public.squad_code();

  insert into public.squads (name, join_code, created_by) values (v_name, v_code, v_user)
  returning id into v_squad;
  insert into public.squad_members (squad_id, user_id, handle, role) values (v_squad, v_user, v_handle, 'owner');
  perform public.maybe_claim_profile_handle(v_user, v_handle);

  return query select v_squad, v_code;
end;
$$;

revoke all on function public.create_squad(text, text) from public;
revoke all on function public.create_squad(text, text) from anon;
grant execute on function public.create_squad(text, text) to authenticated;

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
  perform public.maybe_claim_profile_handle(v_user, v_handle);

  return query select true, v_squad.id, v_squad.name, null::text;
end;
$$;

revoke all on function public.join_squad(text, text) from public;
revoke all on function public.join_squad(text, text) from anon;
grant execute on function public.join_squad(text, text) to authenticated;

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
  perform public.maybe_claim_profile_handle(v_user, v_handle);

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

-- ── 4. Harden send_squad_nudge() notification insert fallback ───────────────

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
    begin
      insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
      values (v_target.user_id, 'squad', v_title, v_body, '/app/squad', now());
    exception when check_violation then
      insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
      values (v_target.user_id, 'system', v_title, v_body, '/app/squad', now());
    end;
  end if;
end;
$$;

revoke all on function public.send_squad_nudge(text, text) from public;
revoke all on function public.send_squad_nudge(text, text) from anon;
grant execute on function public.send_squad_nudge(text, text) to authenticated;
