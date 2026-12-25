-- ============================================================================
-- StudentOS — Social Profiles, Customization, Heatmaps & Kudos
--
-- Brings profiles to life with handle-only identity customization (banner
-- theme, avatar preset, short bio, custom status bubble, pinned badges,
-- per-section visibility toggles), an 84-day activity heatmap, and
-- rate-limited template kudos reactions (zero free-text, zero XP).
--
-- Privacy invariant: public_profile_by_handle() NEVER returns real names
-- or email addresses. Squadmate handles are returned only to signed-in users.
--
-- Idempotent.
-- ============================================================================

-- ── 1. Profile customization columns ────────────────────────────────────────

alter table public.profiles
  add column if not exists bio text,
  add column if not exists status_emoji text,
  add column if not exists status_text text,
  add column if not exists banner_theme text not null default 'aurora',
  add column if not exists avatar_preset text,
  add column if not exists pinned_badges text[] not null default '{}',
  add column if not exists profile_visibility jsonb not null default '{"show_heatmap":true,"show_badges":true,"show_focus_hours":true,"show_activity":true}'::jsonb;

alter table public.profiles
  drop constraint if exists profiles_bio_length;
alter table public.profiles
  add constraint profiles_bio_length
  check (bio is null or char_length(bio) <= 160);

alter table public.profiles
  drop constraint if exists profiles_status_emoji_length;
alter table public.profiles
  add constraint profiles_status_emoji_length
  check (status_emoji is null or char_length(status_emoji) <= 8);

alter table public.profiles
  drop constraint if exists profiles_status_text_length;
alter table public.profiles
  add constraint profiles_status_text_length
  check (status_text is null or char_length(status_text) <= 60);

alter table public.profiles
  drop constraint if exists profiles_banner_theme_check;
alter table public.profiles
  add constraint profiles_banner_theme_check
  check (banner_theme in ('aurora', 'midnight', 'ember', 'mint', 'solar', 'cosmic', 'ocean', 'ink'));

alter table public.profiles
  drop constraint if exists profiles_avatar_preset_check;
alter table public.profiles
  add constraint profiles_avatar_preset_check
  check (avatar_preset is null or avatar_preset ~ '^[a-z0-9_-]{2,24}$');

alter table public.profiles
  drop constraint if exists profiles_pinned_badges_max;
alter table public.profiles
  add constraint profiles_pinned_badges_max
  check (coalesce(array_length(pinned_badges, 1), 0) <= 3);

-- ── 2. Rate-limited template kudos table (locked behind RPCs) ───────────────

create table if not exists public.profile_kudos (
  id                uuid primary key default gen_random_uuid(),
  sender_user_id    uuid not null references auth.users(id) on delete cascade,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  kind              text not null check (kind in ('fire', 'clap', 'bolt', 'target')),
  created_at        timestamptz not null default now()
);

create index if not exists profile_kudos_recipient_created_idx
  on public.profile_kudos (recipient_user_id, created_at desc);

create index if not exists profile_kudos_sender_recipient_idx
  on public.profile_kudos (sender_user_id, recipient_user_id, created_at desc);

create index if not exists profile_kudos_sender_created_idx
  on public.profile_kudos (sender_user_id, created_at desc);

alter table public.profile_kudos enable row level security;
revoke all on public.profile_kudos from anon, authenticated;

-- ── 3. Send kudos RPC (rate-limited, zero free-text, zero XP) ───────────────

create or replace function public.send_profile_kudos(p_target_handle text, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user          uuid := auth.uid();
  v_sender_handle text;
  v_target        public.profiles%rowtype;
  v_kudos_id      uuid;
  v_prefs         jsonb;
  v_label         text;
begin
  if v_user is null then
    raise exception 'Sign in to send kudos.' using errcode = '42501';
  end if;

  if p_kind not in ('fire', 'clap', 'bolt', 'target') then
    raise exception 'Pick a valid kudos reaction.' using errcode = '22023';
  end if;

  -- Serialize caller rate-limit checks.
  perform 1 from public.profiles p where p.id = v_user for update;

  select * into v_target
    from public.profiles p
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_target_handle, '')));
  if not found then
    raise exception 'No student has that handle. Double-check it and try again.' using errcode = '22023';
  end if;

  if v_target.id = v_user then
    raise exception 'You can''t send kudos to yourself.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.profile_kudos k
     where k.sender_user_id = v_user
       and k.recipient_user_id = v_target.id
       and k.created_at > now() - interval '24 hours'
  ) then
    raise exception 'You already sent kudos to them today. Come back tomorrow!' using errcode = '22023';
  end if;

  if (
    select count(*) from public.profile_kudos k
     where k.sender_user_id = v_user
       and k.created_at > now() - interval '24 hours'
  ) >= 20 then
    raise exception 'You''ve sent all your kudos for today. Save the rest for tomorrow.' using errcode = '22023';
  end if;

  insert into public.profile_kudos (sender_user_id, recipient_user_id, kind)
  values (v_user, v_target.id, p_kind)
  returning id into v_kudos_id;

  select coalesce(p.handle, 'A student') into v_sender_handle
    from public.profiles p
   where p.id = v_user;

  v_prefs := v_target.notification_prefs;
  if coalesce((v_prefs ->> 'squads')::boolean, true) then
    v_label := case p_kind
      when 'fire' then '🔥'
      when 'clap' then '👏'
      when 'bolt' then '⚡'
      else '🎯'
    end;
    begin
      insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
      values (
        v_target.id,
        'squad',
        v_label || ' @' || v_sender_handle || ' sent you kudos',
        'Open your profile to see your latest milestones and reactions.',
        '/app/profile',
        now()
      );
    exception when check_violation then
      insert into public.notifications (user_id, kind, title, body, action_url, sent_at)
      values (
        v_target.id,
        'system',
        v_label || ' @' || v_sender_handle || ' sent you kudos',
        'Open your profile to see your latest milestones and reactions.',
        '/app/profile',
        now()
      );
    end;
  end if;

  return v_kudos_id;
end;
$$;

revoke all on function public.send_profile_kudos(text, text) from public;
revoke all on function public.send_profile_kudos(text, text) from anon;
grant execute on function public.send_profile_kudos(text, text) to authenticated;

-- ── 4. Upgraded privacy-safe public profile RPC (ZERO PII) ──────────────────

drop function if exists public.public_profile_by_handle(text);

create or replace function public.public_profile_by_handle(p_handle text)
returns table (
  handle              text,
  level               integer,
  xp                  integer,
  streak              integer,
  longest_streak      integer,
  in_squad            boolean,
  squad_name          text,
  squad_member_count  integer,
  is_me               boolean,
  is_squadmate        boolean,
  joined_at           timestamptz,
  avatar_url          text,
  avatar_preset       text,
  banner_theme        text,
  bio                 text,
  status_emoji        text,
  status_text         text,
  goals               text[],
  profile_visibility  jsonb,
  is_focusing         boolean,
  focus_mode          text,
  focus_started_at    timestamptz,
  focus_ends_at       timestamptz,
  week_focus_minutes  integer,
  total_focus_minutes integer,
  pinned_badges       text[],
  unlocked_badges     jsonb,
  heatmap             jsonb,
  kudos_counts        jsonb,
  viewer_kudos_today  text,
  recent_milestones   jsonb,
  squad_mates         jsonb
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_viewer        uuid := auth.uid();
  v_target        public.profiles%rowtype;
  v_member        public.squad_members%rowtype;
  v_squad         public.squads%rowtype;
  v_squad_count   integer := 0;
  v_is_me         boolean := false;
  v_is_squadmate  boolean := false;
  v_vis           jsonb;
  v_show_heatmap  boolean := true;
  v_show_badges   boolean := true;
  v_show_focus    boolean := true;
  v_show_activity boolean := true;
  v_share_focus   boolean := true;
  v_live          boolean := false;
  v_week_mins     integer := null;
  v_total_mins    integer := null;
  v_badges        jsonb := '[]'::jsonb;
  v_heatmap       jsonb := '[]'::jsonb;
  v_kudos_counts  jsonb;
  v_viewer_kudos  text := null;
  v_milestones    jsonb := '[]'::jsonb;
  v_mates         jsonb := '[]'::jsonb;
  v_tz            text;
  v_today         date;
  v_since         date;
begin
  select * into v_target
    from public.profiles p
   where p.handle is not null
     and lower(p.handle) = lower(btrim(coalesce(p_handle, '')))
   limit 1;
  if not found then
    return;
  end if;

  v_is_me := (v_viewer is not null and v_viewer = v_target.id);

  v_vis := coalesce(
    v_target.profile_visibility,
    '{"show_heatmap":true,"show_badges":true,"show_focus_hours":true,"show_activity":true}'::jsonb
  );
  v_show_heatmap  := v_is_me or coalesce((v_vis ->> 'show_heatmap')::boolean, true);
  v_show_badges   := v_is_me or coalesce((v_vis ->> 'show_badges')::boolean, true);
  v_show_focus    := v_is_me or coalesce((v_vis ->> 'show_focus_hours')::boolean, true);
  v_show_activity := v_is_me or coalesce((v_vis ->> 'show_activity')::boolean, true);
  v_share_focus   := coalesce((v_target.notification_prefs ->> 'share_focus_status')::boolean, true);

  select * into v_member from public.squad_members m where m.user_id = v_target.id;
  if found then
    select * into v_squad from public.squads s where s.id = v_member.squad_id;
    select count(*)::integer into v_squad_count
      from public.squad_members m
     where m.squad_id = v_member.squad_id;

    if v_viewer is not null and not v_is_me then
      v_is_squadmate := exists (
        select 1 from public.squad_members vm
         where vm.squad_id = v_member.squad_id
           and vm.user_id = v_viewer
      );
    end if;

    v_live := v_share_focus
      and v_member.focus_mode is not null
      and v_member.focus_updated_at > now() - interval '2 minutes'
      and (v_member.focus_ends_at is null or v_member.focus_ends_at > now());

    if v_viewer is not null then
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'handle', m.handle,
            'level', coalesce(mp.level, 1),
            'streak', public.effective_streak(m.user_id),
            'is_focusing', (
              coalesce((mp.notification_prefs ->> 'share_focus_status')::boolean, true)
              and m.focus_mode is not null
              and m.focus_updated_at > now() - interval '2 minutes'
              and (m.focus_ends_at is null or m.focus_ends_at > now())
            ),
            'focus_mode', case
              when coalesce((mp.notification_prefs ->> 'share_focus_status')::boolean, true)
               and m.focus_mode is not null
               and m.focus_updated_at > now() - interval '2 minutes'
               and (m.focus_ends_at is null or m.focus_ends_at > now())
              then m.focus_mode
              else null
            end,
            'avatar_url', mp.avatar_url,
            'avatar_preset', mp.avatar_preset
          )
          order by case when m.role = 'owner' then 0 else 1 end, lower(m.handle)
        ),
        '[]'::jsonb
      )
      into v_mates
      from public.squad_members m
      left join public.profiles mp on mp.id = m.user_id
      where m.squad_id = v_member.squad_id
        and m.user_id <> v_target.id;
    end if;
  end if;

  if v_show_focus then
    select coalesce(sum(s.minutes), 0)::integer
      into v_total_mins
      from public.study_sessions s
     where s.user_id = v_target.id;

    select coalesce(sum(s.minutes), 0)::integer
      into v_week_mins
      from public.study_sessions s, public.user_week_window(v_target.id) w
     where s.user_id = v_target.id
       and s.started_at >= w.starts_at
       and s.started_at < w.ends_at;
  end if;

  if v_show_badges then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'badge_id', a.badge_id,
          'unlocked_at', a.unlocked_at
        )
        order by a.unlocked_at desc
      ),
      '[]'::jsonb
    )
    into v_badges
    from public.achievements a
    where a.user_id = v_target.id;
  end if;

  if v_show_heatmap then
    v_tz := coalesce(nullif(v_target.timezone, ''), 'UTC');
    begin
      v_today := (now() at time zone v_tz)::date;
    exception when others then
      v_tz := 'UTC';
      v_today := (now() at time zone 'UTC')::date;
    end;
    v_since := v_today - 83;

    with focus_days as (
      select (s.started_at at time zone v_tz)::date as day_key,
             sum(greatest(0, s.minutes))::integer as mins
        from public.study_sessions s
       where s.user_id = v_target.id
         and s.minutes > 0
         and (s.started_at at time zone v_tz)::date between v_since and v_today
       group by 1
    ),
    habit_days as (
      select h.log_date as day_key,
             count(*)::integer as habits_done
        from public.habit_logs h
       where h.user_id = v_target.id
         and h.log_date between v_since and v_today
       group by 1
    ),
    combined as (
      select coalesce(f.day_key, h.day_key) as day_key,
             coalesce(f.mins, 0) as mins,
             coalesce(h.habits_done, 0) as habits_done
        from focus_days f
        full outer join habit_days h on h.day_key = f.day_key
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'date', to_char(c.day_key, 'YYYY-MM-DD'),
          'level', least(4, greatest(1,
            case
              when c.mins >= 90 or (c.mins >= 50 and c.habits_done >= 2) or c.habits_done >= 5 then 4
              when c.mins >= 50 or c.habits_done >= 3 then 3
              when c.mins >= 20 or c.habits_done >= 2 then 2
              else 1
            end
          ))
        )
        order by c.day_key asc
      ),
      '[]'::jsonb
    )
    into v_heatmap
    from combined c
    where c.mins > 0 or c.habits_done > 0;
  end if;

  select jsonb_build_object(
    'fire', coalesce(count(*) filter (where k.kind = 'fire'), 0),
    'clap', coalesce(count(*) filter (where k.kind = 'clap'), 0),
    'bolt', coalesce(count(*) filter (where k.kind = 'bolt'), 0),
    'target', coalesce(count(*) filter (where k.kind = 'target'), 0),
    'total', coalesce(count(*), 0)
  )
  into v_kudos_counts
  from public.profile_kudos k
  where k.recipient_user_id = v_target.id;

  if v_viewer is not null and not v_is_me then
    select k.kind into v_viewer_kudos
      from public.profile_kudos k
     where k.sender_user_id = v_viewer
       and k.recipient_user_id = v_target.id
       and k.created_at > now() - interval '24 hours'
     order by k.created_at desc
     limit 1;
  end if;

  if v_show_activity then
    with events as (
      select 'badge'::text as kind,
             a.id::text as id,
             a.badge_id as badge_id,
             null::text as kudos_kind,
             null::text as sender_handle,
             a.unlocked_at as at
        from public.achievements a
       where a.user_id = v_target.id
         and v_show_badges
      union all
      select 'kudos'::text as kind,
             k.id::text as id,
             null::text as badge_id,
             k.kind as kudos_kind,
             sp.handle as sender_handle,
             k.created_at as at
        from public.profile_kudos k
        left join public.profiles sp on sp.id = k.sender_user_id
       where k.recipient_user_id = v_target.id
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', e.kind,
          'id', e.id,
          'badge_id', e.badge_id,
          'kudos_kind', e.kudos_kind,
          'sender_handle', e.sender_handle,
          'at', e.at
        )
        order by e.at desc
      ),
      '[]'::jsonb
    )
    into v_milestones
    from (select * from events order by at desc limit 8) e;
  end if;

  return query select
    v_target.handle,
    coalesce(v_target.level, 1),
    coalesce(v_target.xp, 0),
    public.effective_streak(v_target.id),
    coalesce(v_target.longest_streak, 0),
    (v_squad.id is not null),
    v_squad.name,
    v_squad_count,
    v_is_me,
    v_is_squadmate,
    v_target.created_at,
    v_target.avatar_url,
    v_target.avatar_preset,
    coalesce(v_target.banner_theme, 'aurora'),
    v_target.bio,
    v_target.status_emoji,
    v_target.status_text,
    coalesce(v_target.goals, '{}'::text[]),
    v_vis,
    v_live,
    case when v_live then v_member.focus_mode else null end,
    case when v_live then v_member.focus_started_at else null end,
    case when v_live then v_member.focus_ends_at else null end,
    v_week_mins,
    v_total_mins,
    case when v_show_badges then coalesce(v_target.pinned_badges, '{}'::text[]) else '{}'::text[] end,
    v_badges,
    v_heatmap,
    v_kudos_counts,
    v_viewer_kudos,
    v_milestones,
    v_mates;
end;
$$;

revoke all on function public.public_profile_by_handle(text) from public;
grant execute on function public.public_profile_by_handle(text) to anon, authenticated;
