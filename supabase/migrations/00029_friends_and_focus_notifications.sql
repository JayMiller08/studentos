-- ============================================================================
-- StudentOS — Private Friends, Squad Invite Acceptance Alerts & Focus Alerts
--
-- 1. Adds `public.friendships` (locked behind RLS & SECURITY DEFINER RPCs) so
--    every user has a private Friends list on their own profile that NEVER
--    appears on other users' public profiles or logged-out views.
-- 2. Upgrades `respond_squad_invite('accept')` to notify the inviter when their
--    friend accepts the squad invite and auto-connect them as friends.
-- 3. Upgrades `set_squad_focus_status()` to notify squadmates when a member
--    starts a Pomodoro or Deep Work session (respecting `share_focus_status`
--    and teammates' `squads` notification preference, with heartbeat dedup
--    and a 15-minute cooldown so heartbeats never spam).
--
-- Idempotent.
-- ============================================================================

-- ── 1. Private helper: safe squad notification insert ───────────────────────

create or replace function public.notify_user_squad(
  p_user_id    uuid,
  p_title      text,
  p_body       text,
  p_action_url text default '/app/squad'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prefs jsonb;
begin
  select p.notification_prefs into v_prefs
    from public.profiles p
   where p.id = p_user_id;

  if not found then
    return;
  end if;

  if not coalesce((v_prefs ->> 'squads')::boolean, true) then
    return;
  end if;

  begin
    insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
    values (p_user_id, 'squad', p_title, p_body, p_action_url, now());
  exception when check_violation then
    insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
    values (p_user_id, 'system', p_title, p_body, p_action_url, now());
  end;
end;
$$;

revoke all on function public.notify_user_squad(uuid, text, text, text) from public;
revoke all on function public.notify_user_squad(uuid, text, text, text) from anon;
revoke all on function public.notify_user_squad(uuid, text, text, text) from authenticated;

-- ── 2. Private friendships table (locked behind RPCs) ───────────────────────

create table if not exists public.friendships (
  id                uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references auth.users(id) on delete cascade,
  addressee_user_id uuid not null references auth.users(id) on delete cascade,
  status            text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at        timestamptz not null default now(),
  responded_at      timestamptz,
  constraint friendships_no_self check (requester_user_id <> addressee_user_id)
);

create unique index if not exists friendships_active_pair_idx
  on public.friendships (
    least(requester_user_id, addressee_user_id),
    greatest(requester_user_id, addressee_user_id)
  )
  where status in ('pending', 'accepted');

create index if not exists friendships_addressee_status_idx
  on public.friendships (addressee_user_id, status, created_at desc);

create index if not exists friendships_requester_status_idx
  on public.friendships (requester_user_id, status, created_at desc);

create index if not exists friendships_requester_created_idx
  on public.friendships (requester_user_id, created_at desc);

alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;

-- ── 3. Private Friends RPCs (strictly scoped to auth.uid()) ─────────────────

create or replace function public.my_friends()
returns table (
  friendship_id uuid,
  relationship  text,
  handle        text,
  level         integer,
  streak        integer,
  in_squad      boolean,
  squad_name    text,
  is_focusing   boolean,
  focus_mode    text,
  avatar_url    text,
  avatar_preset text,
  created_at    timestamptz,
  responded_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to view your friends.' using errcode = '42501';
  end if;

  return query
    select
      f.id as friendship_id,
      case
        when f.status = 'accepted' then 'friend'::text
        when f.addressee_user_id = v_user then 'incoming'::text
        else 'outgoing'::text
      end as relationship,
      coalesce(p.handle, m.handle) as handle,
      coalesce(p.level, 1) as level,
      public.effective_streak(peer.peer_id) as streak,
      (s.id is not null) as in_squad,
      s.name as squad_name,
      (
        coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
        and m.focus_mode is not null
        and m.focus_updated_at > now() - interval '2 minutes'
        and (m.focus_ends_at is null or m.focus_ends_at > now())
      ) as is_focusing,
      case
        when coalesce((p.notification_prefs ->> 'share_focus_status')::boolean, true)
         and m.focus_mode is not null
         and m.focus_updated_at > now() - interval '2 minutes'
         and (m.focus_ends_at is null or m.focus_ends_at > now())
        then m.focus_mode
        else null
      end as focus_mode,
      p.avatar_url,
      p.avatar_preset,
      f.created_at,
      f.responded_at
    from public.friendships f
    cross join lateral (
      select case
        when f.requester_user_id = v_user then f.addressee_user_id
        else f.requester_user_id
      end as peer_id
    ) peer
    join public.profiles p on p.id = peer.peer_id
    left join public.squad_members m on m.user_id = peer.peer_id
    left join public.squads s on s.id = m.squad_id
    where (f.requester_user_id = v_user or f.addressee_user_id = v_user)
      and f.status in ('pending', 'accepted')
      and coalesce(p.handle, m.handle) is not null
    order by
      case
        when f.status = 'pending' and f.addressee_user_id = v_user then 0
        when f.status = 'accepted' then 1
        else 2
      end,
      f.created_at desc;
end;
$$;

revoke all on function public.my_friends() from public;
revoke all on function public.my_friends() from anon;
grant execute on function public.my_friends() to authenticated;

create or replace function public.friend_status_with(p_target_handle text)
returns table (
  relationship  text,
  friendship_id uuid
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user   uuid := auth.uid();
  v_target uuid;
  v_row    public.friendships%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to check friendship status.' using errcode = '42501';
  end if;

  select p.id into v_target
    from public.profiles p
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_target_handle, '')))
   limit 1;

  if v_target is null or v_target = v_user then
    return query select 'none'::text, null::uuid;
    return;
  end if;

  select * into v_row
    from public.friendships f
   where least(f.requester_user_id, f.addressee_user_id) = least(v_user, v_target)
     and greatest(f.requester_user_id, f.addressee_user_id) = greatest(v_user, v_target)
     and f.status in ('pending', 'accepted')
   limit 1;

  if not found then
    return query select 'none'::text, null::uuid;
    return;
  end if;

  return query select
    case
      when v_row.status = 'accepted' then 'friend'::text
      when v_row.addressee_user_id = v_user then 'incoming'::text
      else 'outgoing'::text
    end,
    v_row.id;
end;
$$;

revoke all on function public.friend_status_with(text) from public;
revoke all on function public.friend_status_with(text) from anon;
grant execute on function public.friend_status_with(text) to authenticated;

create or replace function public.send_friend_request(p_target_handle text)
returns table (
  friendship_id uuid,
  status        text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user          uuid := auth.uid();
  v_sender_handle text;
  v_target        public.profiles%rowtype;
  v_existing      public.friendships%rowtype;
  v_id            uuid;
begin
  if v_user is null then
    raise exception 'Sign in to add a friend.' using errcode = '42501';
  end if;

  -- Serialize caller's daily rate limit check.
  perform 1 from public.profiles p where p.id = v_user for update;

  select coalesce(p.handle, m.handle) into v_sender_handle
    from public.profiles p
    left join public.squad_members m on m.user_id = p.id
   where p.id = v_user;

  if v_sender_handle is null then
    raise exception 'Claim a @handle on your profile before adding friends.' using errcode = '22023';
  end if;

  if (
    select count(*) from public.friendships f
     where f.requester_user_id = v_user
       and f.created_at > now() - interval '24 hours'
  ) >= 20 then
    raise exception 'You''ve sent too many friend requests today. Try again tomorrow.' using errcode = '22023';
  end if;

  select * into v_target
    from public.profiles p
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_target_handle, '')));
  if not found then
    raise exception 'No student has that handle. Double-check it and try again.' using errcode = '22023';
  end if;

  if v_target.id = v_user then
    raise exception 'You can''t add yourself as a friend.' using errcode = '22023';
  end if;

  select * into v_existing
    from public.friendships f
   where least(f.requester_user_id, f.addressee_user_id) = least(v_user, v_target.id)
     and greatest(f.requester_user_id, f.addressee_user_id) = greatest(v_user, v_target.id)
     and f.status in ('pending', 'accepted')
   for update;

  if found then
    if v_existing.status = 'accepted' then
      raise exception 'You''re already friends with @%.', v_target.handle using errcode = '22023';
    end if;

    if v_existing.requester_user_id = v_user then
      raise exception 'A friend request to @% is already pending.', v_target.handle using errcode = '22023';
    end if;

    -- Mutual request: accept immediately and notify the original requester.
    update public.friendships
       set status = 'accepted',
           responded_at = now()
     where id = v_existing.id;

    perform public.notify_user_squad(
      v_target.id,
      '@' || v_sender_handle || ' accepted your friend request',
      'You are now friends. Open your profile to see your friends list.',
      '/app/profile'
    );

    return query select v_existing.id, 'accepted'::text;
    return;
  end if;

  insert into public.friendships (requester_user_id, addressee_user_id, status)
  values (v_user, v_target.id, 'pending')
  returning id into v_id;

  perform public.notify_user_squad(
    v_target.id,
    '@' || v_sender_handle || ' sent you a friend request',
    'Open your profile or notifications to accept or decline.',
    '/app/profile'
  );

  return query select v_id, 'pending'::text;
end;
$$;

revoke all on function public.send_friend_request(text) from public;
revoke all on function public.send_friend_request(text) from anon;
grant execute on function public.send_friend_request(text) to authenticated;

create or replace function public.respond_friend_request(
  p_friendship_id uuid,
  p_action        text
)
returns table (
  friendship_id uuid,
  friend_handle text,
  status        text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user             uuid := auth.uid();
  v_row              public.friendships%rowtype;
  v_my_handle        text;
  v_requester_handle text;
begin
  if v_user is null then
    raise exception 'Sign in to respond to a friend request.' using errcode = '42501';
  end if;

  if p_action not in ('accept', 'decline') then
    raise exception 'Choose accept or decline.' using errcode = '22023';
  end if;

  select * into v_row
    from public.friendships f
   where f.id = p_friendship_id
     and f.addressee_user_id = v_user
     and f.status = 'pending'
     for update;

  if not found then
    raise exception 'That friend request is no longer available.' using errcode = '22023';
  end if;

  select coalesce(p.handle, m.handle, 'A student') into v_requester_handle
    from public.profiles p
    left join public.squad_members m on m.user_id = p.id
   where p.id = v_row.requester_user_id;

  if p_action = 'decline' then
    update public.friendships
       set status = 'declined',
           responded_at = now()
     where id = v_row.id;

    return query select v_row.id, coalesce(v_requester_handle, 'student'), 'declined'::text;
    return;
  end if;

  select coalesce(p.handle, m.handle, 'A student') into v_my_handle
    from public.profiles p
    left join public.squad_members m on m.user_id = p.id
   where p.id = v_user;

  update public.friendships
     set status = 'accepted',
         responded_at = now()
   where id = v_row.id;

  perform public.notify_user_squad(
    v_row.requester_user_id,
    '@' || coalesce(v_my_handle, 'A student') || ' accepted your friend request',
    'You are now friends. Open your profile to see your friends list.',
    '/app/profile'
  );

  return query select v_row.id, coalesce(v_requester_handle, 'student'), 'accepted'::text;
end;
$$;

revoke all on function public.respond_friend_request(uuid, text) from public;
revoke all on function public.respond_friend_request(uuid, text) from anon;
grant execute on function public.respond_friend_request(uuid, text) to authenticated;

create or replace function public.cancel_friend_request(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_row  public.friendships%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to cancel a friend request.' using errcode = '42501';
  end if;

  select * into v_row
    from public.friendships f
   where f.id = p_friendship_id
     and f.requester_user_id = v_user
     and f.status = 'pending'
     for update;

  if not found then
    raise exception 'That friend request is no longer available.' using errcode = '22023';
  end if;

  update public.friendships
     set status = 'cancelled',
         responded_at = now()
   where id = v_row.id;
end;
$$;

revoke all on function public.cancel_friend_request(uuid) from public;
revoke all on function public.cancel_friend_request(uuid) from anon;
grant execute on function public.cancel_friend_request(uuid) to authenticated;

create or replace function public.remove_friend(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_row  public.friendships%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to manage your friends.' using errcode = '42501';
  end if;

  select * into v_row
    from public.friendships f
   where f.id = p_friendship_id
     and (f.requester_user_id = v_user or f.addressee_user_id = v_user)
     and f.status = 'accepted'
     for update;

  if not found then
    raise exception 'That friend is no longer in your list.' using errcode = '22023';
  end if;

  delete from public.friendships where id = v_row.id;
end;
$$;

revoke all on function public.remove_friend(uuid) from public;
revoke all on function public.remove_friend(uuid) from anon;
grant execute on function public.remove_friend(uuid) to authenticated;

-- ── 4. Upgrade send_squad_invite() & respond_squad_invite() ─────────────────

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

  perform public.notify_user_squad(
    v_target.id,
    '@' || v_sender.handle || ' invited you to ' || v_squad.name,
    'Open Squads or Notifications to accept or decline the invitation.',
    '/app/squad'
  );

  return v_invite_id;
end;
$$;

revoke all on function public.send_squad_invite(text) from public;
revoke all on function public.send_squad_invite(text) from anon;
grant execute on function public.send_squad_invite(text) to authenticated;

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
  v_existing_f     public.friendships%rowtype;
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

  -- Connect inviter and invitee as friends automatically if not already linked.
  if v_invite.inviter_user_id <> v_user then
    select * into v_existing_f
      from public.friendships f
     where least(f.requester_user_id, f.addressee_user_id) = least(v_invite.inviter_user_id, v_user)
       and greatest(f.requester_user_id, f.addressee_user_id) = greatest(v_invite.inviter_user_id, v_user)
       and f.status in ('pending', 'accepted')
     for update;

    if found then
      if v_existing_f.status = 'pending' then
        update public.friendships
           set status = 'accepted',
               responded_at = now()
         where id = v_existing_f.id;
      end if;
    else
      begin
        insert into public.friendships (
          requester_user_id, addressee_user_id, status, responded_at
        ) values (
          v_invite.inviter_user_id, v_user, 'accepted', now()
        );
      exception when unique_violation then
        null;
      end;
    end if;

    -- Notify the inviter that their friend accepted the squad invite.
    perform public.notify_user_squad(
      v_invite.inviter_user_id,
      '@' || v_handle || ' accepted your squad invite',
      '@' || v_handle || ' joined ' || v_squad.name || '.',
      '/app/squad'
    );
  end if;

  return query select v_squad.id, v_squad.name;
end;
$$;

revoke all on function public.respond_squad_invite(uuid, text, text) from public;
revoke all on function public.respond_squad_invite(uuid, text, text) from anon;
grant execute on function public.respond_squad_invite(uuid, text, text) to authenticated;

-- ── 5. Notify squadmates when a member starts focusing ──────────────────────

alter table public.squad_members
  add column if not exists focus_notified_at timestamptz;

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
     where id = v_member.id;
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
   where id = v_member.id;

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
