-- ============================================================================
-- StudentOS — Web Push Subscriptions (VAPID)
--
-- Stores per-device Web Push endpoints and ECDH/auth encryption keys for
-- delivering notifications when the app is closed via the `send-push` Edge
-- Function (triggered by a Supabase Database Webhook on `public.notifications`
-- INSERT, plus authenticated test pushes).
--
-- Idempotent.
-- ============================================================================

create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  user_agent   text,
  last_used_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint push_subscriptions_endpoint_https check (
    endpoint like 'https://%' and char_length(endpoint) between 20 and 2048
  ),
  constraint push_subscriptions_p256dh_valid check (
    char_length(p256dh) between 16 and 512
  ),
  constraint push_subscriptions_auth_valid check (
    char_length(auth) between 8 and 256
  )
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

drop trigger if exists set_updated_at on public.push_subscriptions;
create trigger set_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid() = user_id);

-- ── Claim & upsert a device push subscription ───────────────────────────────
-- Uses SECURITY DEFINER so that if another account previously subscribed on
-- the same shared browser endpoint, ownership safely transfers to auth.uid()
-- instead of failing on the UNIQUE(endpoint) constraint or leaking pushes.
-- Also caps stored subscriptions per user at 10 (pruning the oldest).

create or replace function public.upsert_push_subscription(
  p_endpoint   text,
  p_p256dh     text,
  p_auth       text,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user       uuid := auth.uid();
  v_endpoint   text := btrim(coalesce(p_endpoint, ''));
  v_p256dh     text := btrim(coalesce(p_p256dh, ''));
  v_auth       text := btrim(coalesce(p_auth, ''));
  v_user_agent text := nullif(left(btrim(coalesce(p_user_agent, '')), 300), '');
  v_id         uuid;
begin
  if v_user is null then
    raise exception 'Sign in to enable push notifications.' using errcode = '42501';
  end if;

  if v_endpoint not like 'https://%' or char_length(v_endpoint) < 20 or char_length(v_endpoint) > 2048 then
    raise exception 'Invalid push subscription endpoint.' using errcode = '22023';
  end if;

  if char_length(v_p256dh) < 16 or char_length(v_p256dh) > 512 then
    raise exception 'Invalid push encryption key.' using errcode = '22023';
  end if;

  if char_length(v_auth) < 8 or char_length(v_auth) > 256 then
    raise exception 'Invalid push authentication secret.' using errcode = '22023';
  end if;

  -- Serialize per-user subscription updates and cap enforcement.
  perform 1 from public.profiles p where p.id = v_user for update;

  insert into public.push_subscriptions (
    user_id, endpoint, p256dh, auth, user_agent, last_used_at
  )
  values (
    v_user, v_endpoint, v_p256dh, v_auth, v_user_agent, now()
  )
  on conflict (endpoint) do update
    set user_id      = excluded.user_id,
        p256dh       = excluded.p256dh,
        auth         = excluded.auth,
        user_agent   = excluded.user_agent,
        last_used_at = now()
  returning id into v_id;

  -- Keep at most 10 most-recently-used device subscriptions per user.
  delete from public.push_subscriptions
   where id in (
     select ps.id
       from public.push_subscriptions ps
      where ps.user_id = v_user
      order by ps.last_used_at desc, ps.created_at desc
      offset 10
   );

  return v_id;
end;
$$;

revoke all on function public.upsert_push_subscription(text, text, text, text) from public;
revoke all on function public.upsert_push_subscription(text, text, text, text) from anon;
grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated;

-- ── Remove a single device subscription for the signed-in user ──────────────

create or replace function public.remove_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user     uuid := auth.uid();
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
begin
  if v_user is null then
    raise exception 'Sign in to manage push notifications.' using errcode = '42501';
  end if;

  if v_endpoint = '' then
    return;
  end if;

  delete from public.push_subscriptions
   where user_id = v_user
     and endpoint = v_endpoint;
end;
$$;

revoke all on function public.remove_push_subscription(text) from public;
revoke all on function public.remove_push_subscription(text) from anon;
grant execute on function public.remove_push_subscription(text) to authenticated;
