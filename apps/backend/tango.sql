-- Tango's whole backend: tables, and the functions the website calls.
-- Run it in the Supabase SQL editor. It is safe to run again: it only adds or replaces.
--
-- The tables are in a schema of their own, which Supabase keeps off the internet.
-- The website can only call the public.tango_* functions at the bottom.

create schema if not exists tango;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists tango.players (
  id          integer generated always as identity primary key,
  email       text not null unique,
  name        text,
  phone_hash  text,
  start_level integer,
  created_at  timestamptz not null default now()
);

create table if not exists tango.invites (
  email      text primary key,
  created_at timestamptz not null default now()
);

create table if not exists tango.sessions (
  token_hash text primary key,
  player_id  integer not null references tango.players (id) on delete cascade,
  expires_at bigint not null
);

create table if not exists tango.login_tries (
  email      text primary key,
  tries      integer not null,
  started_at bigint not null
);

create table if not exists tango.games (
  player_id  integer not null references tango.players (id) on delete cascade,
  key        text not null,
  board      text not null,
  elapsed_ms integer not null,
  hints_used integer not null,
  status     text not null check (status in ('playing', 'solved')),
  best_ms    integer,
  best_hints integer,
  updated_at timestamptz not null default now(),
  primary key (player_id, key)
);

create index if not exists games_by_best on tango.games (key, best_ms) where best_ms is not null;

-- One row: who runs Tango. With no row anyone may sign in, which is only for a copy on your own computer.
create table if not exists tango.settings (
  only_row    boolean primary key default true check (only_row),
  admin_email text not null
);

alter table tango.players enable row level security;
alter table tango.invites enable row level security;
alter table tango.sessions enable row level security;
alter table tango.login_tries enable row level security;
alter table tango.games enable row level security;
alter table tango.settings enable row level security;

-- ---------------------------------------------------------------------------
-- Helpers. None of these can be called from the website.
-- ---------------------------------------------------------------------------

-- Stops the request. The website shows `reason` to the player, with `status` as the HTTP status.
create or replace function tango.fail(status integer, reason text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'PT' || status, message = reason;
end $$;

-- Refuses without undoing what the request already saved, such as the count of sign-in tries.
create or replace function tango.refuse(status integer, reason text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform set_config('response.status', status::text, true);
  return jsonb_build_object('message', reason);
end $$;

-- The time in milliseconds. Tests set tango.test_now to move the clock.
create or replace function tango.now_ms() returns bigint
language sql set search_path = '' as $$
  select coalesce(nullif(current_setting('tango.test_now', true), '')::bigint,
                  (extract(epoch from clock_timestamp()) * 1000)::bigint)
$$;

create or replace function tango.hash_cost() returns integer
language sql set search_path = '' as $$
  select coalesce(nullif(current_setting('tango.hash_cost', true), '')::integer, 10)
$$;

create or replace function tango.token_hash(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$$;

create or replace function tango.norm_email(p_input text) returns text
language sql immutable set search_path = '' as $$
  select case when length(e) <= 254 and e ~ '^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$' then e end
  from (select lower(btrim(coalesce(p_input, ''), E' \t\n\r')) as e) x
$$;

-- Keeps the last 10 digits, so +91 98765 43210, 098765 43210 and 9876543210 are the same number.
create or replace function tango.norm_phone(p_input text) returns text
language sql immutable set search_path = '' as $$
  select case when p_input ~ '^[\d\s()+.-]+$' and length(d) between 7 and 15 then right(d, 10) end
  from (select regexp_replace(regexp_replace(coalesce(p_input, ''), '\D', '', 'g'), '^0+', '') as d) x
$$;

create or replace function tango.tidy_name(p_input text) returns text
language plpgsql set search_path = '' as $$
declare
  tidy text := btrim(regexp_replace(coalesce(p_input, ''), '[[:cntrl:][:space:]\u200B-\u200F\u2028-\u202E\u2060\uFEFF]+', ' ', 'g'));
begin
  if tidy = '' or char_length(tidy) > 24 then
    perform tango.fail(400, 'Pick a name of 1 to 24 characters.');
  end if;
  return tidy;
end $$;

-- The level a new player starts at, from how well they say they know the game.
create or replace function tango.start_level_of(p_start text) returns integer
language plpgsql set search_path = '' as $$
begin
  if coalesce(p_start, '') = '' then return null; end if;
  if p_start = 'easy' then return 1; end if;
  if p_start = 'medium' then return 11; end if;
  if p_start = 'hard' then return 31; end if;
  perform tango.fail(400, 'Pick easy, medium or hard.');
end $$;

create or replace function tango.is_admin(p_email text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from tango.settings s where s.admin_email = p_email)
$$;

-- Read on every request, so removing someone takes effect at once.
create or replace function tango.is_invited(p_email text) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from tango.settings)
      or tango.is_admin(p_email)
      or exists (select 1 from tango.invites i where i.email = p_email)
$$;

create or replace function tango.invited_email(p_input text) returns text
language plpgsql set search_path = '' as $$
declare
  email text := tango.norm_email(p_input);
begin
  if email is null then
    perform tango.fail(400, 'That doesn''t look like an email address.');
  end if;
  if not tango.is_invited(email) then
    perform tango.fail(403, 'This email isn''t invited. Ask the person who runs Tango to add it.');
  end if;
  return email;
end $$;

-- The signed-in player, or a row of nulls.
create or replace function tango.find_player(p_token text) returns tango.players
language plpgsql set search_path = '' as $$
declare
  me tango.players;
begin
  select p.* into me from tango.sessions s join tango.players p on p.id = s.player_id
  where s.token_hash = tango.token_hash(p_token) and s.expires_at > tango.now_ms();
  if me.id is not null and not tango.is_invited(me.email) then
    me := null;
  end if;
  return me;
end $$;

create or replace function tango.player_of(p_token text) returns tango.players
language plpgsql set search_path = '' as $$
declare
  me tango.players := tango.find_player(p_token);
begin
  if me.id is null then
    perform tango.fail(401, 'Sign in to play.');
  end if;
  return me;
end $$;

create or replace function tango.admin_of(p_token text) returns tango.players
language plpgsql set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
begin
  if not tango.is_admin(me.email) then
    perform tango.fail(403, 'Only the person who runs Tango can do that.');
  end if;
  return me;
end $$;

-- One past the highest level the player has solved, or where they chose to start.
create or replace function tango.reached(p_player_id integer, p_start_level integer) returns integer
language sql stable set search_path = '' as $$
  select least(greatest(coalesce(p_start_level, 1), coalesce((
    select max(substr(g.key, 7)::integer) from tango.games g
    where g.player_id = p_player_id and g.best_ms is not null and g.key like 'level:%'), 0) + 1), 99999)
$$;

-- A player's "today" can be a day either side of UTC, depending on where they are.
create or replace function tango.require_today(p_date text) returns void
language plpgsql set search_path = '' as $$
declare
  day date;
  utc_today date := (to_timestamp(tango.now_ms() / 1000.0) at time zone 'UTC')::date;
begin
  begin
    if p_date ~ '^\d{4}-\d{2}-\d{2}$' then day := p_date::date; end if;
  exception when others then
    day := null;
  end;
  if day is null then
    perform tango.fail(400, 'That is not a date.');
  end if;
  if abs(day - utc_today) > 1 then
    perform tango.fail(403, 'That daily puzzle is not open today.');
  end if;
end $$;

-- Levels open one by one, but the first level of each difficulty (1, 11 and 31) is always open.
create or replace function tango.require_playable(p_player tango.players, p_key text) returns void
language plpgsql set search_path = '' as $$
declare
  level integer;
begin
  if p_key ~ '^level:[1-9]\d{0,4}$' then
    level := substr(p_key, 7)::integer;
    if level > tango.reached(p_player.id, p_player.start_level) and level not in (1, 11, 31) then
      perform tango.fail(403, 'Finish the level before this one first.');
    end if;
  elsif p_key ~ '^daily:' then
    perform tango.require_today(substr(p_key, 7));
  else
    perform tango.fail(404, 'There is no such puzzle.');
  end if;
end $$;

-- A finished grid that keeps the rules every puzzle shares. The signs between cells are checked in the
-- browser, because only the browser can build the puzzle.
create or replace function tango.is_complete(p_board text) returns boolean
language sql immutable set search_path = '' as $$
  select p_board ~ '^[12]{36}$' and not exists (
    select 1 from generate_series(0, 5) i, lateral (
      select string_agg(substr(p_board, i * 6 + j + 1, 1), '' order by j) as line from generate_series(0, 5) j
      union all
      select string_agg(substr(p_board, j * 6 + i + 1, 1), '' order by j) from generate_series(0, 5) j
    ) lines
    where length(replace(lines.line, '1', '')) <> 3 or lines.line ~ '111|222')
$$;

create or replace function tango.game_json(g tango.games) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', g.key, 'board', g.board, 'elapsedMs', g.elapsed_ms, 'hintsUsed', g.hints_used,
    'status', g.status,
    'best', case when g.best_ms is not null then jsonb_build_object('ms', g.best_ms, 'hints', coalesce(g.best_hints, 0)) end)
$$;

-- Everyone who may sign in, the admin first, with how far each has got. Only the admin sees this.
create or replace function tango.friends_json() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'name', p.name, 'joined', p.id is not null,
           'admin', tango.is_admin(i.email),
           'level', case when p.id is not null then tango.reached(p.id, p.start_level) end,
           'solved', (select count(*) from tango.games g where g.player_id = p.id and g.best_ms is not null),
           'lastPlayed', (select max(g.updated_at) from tango.games g where g.player_id = p.id))
         order by tango.is_admin(i.email) desc, i.email), '[]'::jsonb)
  from (select email from tango.invites union select admin_email from tango.settings) i
  left join tango.players p on p.email = i.email
$$;

-- ---------------------------------------------------------------------------
-- What the website calls. Each runs with the owner's rights and checks the caller itself.
-- ---------------------------------------------------------------------------

create or replace function public.tango_ping() returns boolean
language sql security definer set search_path = '' as $$
  select count(*) >= 0 from tango.settings
$$;

create or replace function public.tango_session(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.find_player(p_token);
begin
  if me.id is null then
    return jsonb_build_object('player', null);
  end if;
  return jsonb_build_object('player',
    jsonb_build_object('email', me.email, 'name', me.name, 'admin', tango.is_admin(me.email)));
end $$;

-- The first step of signing in: says whether this email has an account yet.
create or replace function public.tango_check_email(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := tango.invited_email(p_email);
  player tango.players;
begin
  select p.* into player from tango.players p where p.email = v_email;
  return jsonb_build_object('known', player.phone_hash is not null, 'name', player.name, 'admin', tango.is_admin(v_email));
end $$;

-- A first sign-in creates the player, with the name and starting difficulty when the page sent them.
-- Friends give a phone number, which works as their password. The admin gives a real password.
create or replace function public.tango_sign_in(p_email text, p_secret text, p_name text default null, p_start text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := tango.invited_email(p_email);
  admin boolean := tango.is_admin(v_email);
  secret text;
  tries_so_far integer;
  known_hash text;
  v_player_id integer;
  new_name text;
  new_start integer;
  token text;
begin
  if admin then
    if char_length(coalesce(p_secret, '')) not between 8 and 72 then
      perform tango.fail(400, 'Use a password of at least 8 characters.');
    end if;
    secret := p_secret;
  else
    secret := tango.norm_phone(p_secret);
    if secret is null then
      perform tango.fail(400, 'That doesn''t look like a phone number.');
    end if;
  end if;

  delete from tango.login_tries t where t.started_at <= tango.now_ms() - 900000;
  insert into tango.login_tries as t (email, tries, started_at) values (v_email, 1, tango.now_ms())
  on conflict on constraint login_tries_pkey do update set tries = t.tries + 1
  returning t.tries into tries_so_far;
  if tries_so_far > 10 then
    return tango.refuse(429, 'Too many tries for that email. Wait 15 minutes.');
  end if;

  select p.id, p.phone_hash into v_player_id, known_hash from tango.players p where p.email = v_email;
  if known_hash is not null then
    if extensions.crypt(secret, known_hash) <> known_hash then
      return tango.refuse(401, case when admin then 'That password isn''t right.'
                                    else 'That phone number doesn''t match this email.' end);
    end if;
  else
    if coalesce(p_name, '') <> '' or coalesce(p_start, '') <> '' then
      new_name := tango.tidy_name(p_name);
      new_start := tango.start_level_of(p_start);
    end if;
    -- Also lets someone whose number was cleared set a new one, unless another sign-in set it a moment ago.
    insert into tango.players as p (email, phone_hash, name, start_level)
    values (v_email, extensions.crypt(secret, extensions.gen_salt('bf', tango.hash_cost())), new_name, new_start)
    on conflict on constraint players_email_key do update
      set phone_hash = excluded.phone_hash, name = coalesce(excluded.name, p.name),
          start_level = coalesce(p.start_level, excluded.start_level)
      where p.phone_hash is null
    returning p.id into v_player_id;
    if v_player_id is null then
      return tango.refuse(401, 'That phone number doesn''t match this email.');
    end if;
  end if;

  token := encode(extensions.gen_random_bytes(32), 'hex');
  delete from tango.sessions s where s.expires_at < tango.now_ms();
  insert into tango.sessions (token_hash, player_id, expires_at)
  values (tango.token_hash(token), v_player_id, tango.now_ms() + 15552000000); -- 180 days
  return jsonb_build_object('token', token);
end $$;

create or replace function public.tango_sign_out(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from tango.sessions s where s.token_hash = tango.token_hash(p_token);
  return jsonb_build_object('ok', true);
end $$;

-- `p_start` is asked once, so a later answer changes nothing.
create or replace function public.tango_rename(p_token text, p_name text, p_start text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  tidy text := tango.tidy_name(p_name);
  chosen integer := tango.start_level_of(p_start);
begin
  update tango.players p set name = tidy, start_level = coalesce(p.start_level, chosen) where p.id = me.id;
  return jsonb_build_object('name', tidy);
end $$;

-- The facts the home page is worked out from: every puzzle the player has solved, and today's game.
create or replace function public.tango_overview(p_token text, p_today text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  daily tango.games;
begin
  perform tango.require_today(p_today);
  select g.* into daily from tango.games g where g.player_id = me.id and g.key = 'daily:' || p_today;
  return jsonb_build_object(
    'solved', coalesce((select jsonb_agg(g.key) from tango.games g where g.player_id = me.id and g.best_ms is not null), '[]'::jsonb),
    'startLevel', coalesce(me.start_level, 1),
    'daily', case when daily.key is not null then tango.game_json(daily) end);
end $$;

-- The saved game, or null when the player hasn't started this puzzle.
create or replace function public.tango_game(p_token text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  game tango.games;
begin
  perform tango.require_playable(me, p_key);
  select g.* into game from tango.games g where g.player_id = me.id and g.key = p_key;
  return case when game.key is not null then tango.game_json(game) end;
end $$;

-- A solved game only changes through tango_replay, even when two saves arrive at the same moment.
create or replace function public.tango_save(p_token text, p_key text, p_board text, p_elapsed_ms integer,
  p_hints integer, p_solved boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  before tango.games;
  saved tango.games;
  elapsed integer;
  hints integer;
  done boolean;
  faster boolean;
begin
  perform tango.require_playable(me, p_key);
  if p_board is null or p_board !~ '^[012]{36}$' or p_elapsed_ms is null or p_elapsed_ms not between 0 and 2000000000
     or p_hints is null or p_hints not between 0 and 10000 then
    perform tango.fail(400, 'That save is not valid.');
  end if;

  select g.* into before from tango.games g where g.player_id = me.id and g.key = p_key;
  if before.status = 'solved' then
    return tango.game_json(before);
  end if;

  elapsed := greatest(p_elapsed_ms, coalesce(before.elapsed_ms, 0));
  hints := greatest(p_hints, coalesce(before.hints_used, 0));
  done := coalesce(p_solved, false) and tango.is_complete(p_board);
  faster := done and (before.best_ms is null or before.best_ms > elapsed);

  insert into tango.games as g (player_id, key, board, elapsed_ms, hints_used, status, best_ms, best_hints)
  values (me.id, p_key, p_board, elapsed, hints, case when done then 'solved' else 'playing' end,
          case when faster then elapsed else before.best_ms end, case when faster then hints else before.best_hints end)
  on conflict on constraint games_pkey do update
    set board = excluded.board, elapsed_ms = excluded.elapsed_ms, hints_used = excluded.hints_used,
        status = excluded.status, best_ms = excluded.best_ms, best_hints = excluded.best_hints, updated_at = now()
    where g.status = 'playing'
  returning g.* into saved;
  if saved.key is null then
    select g.* into saved from tango.games g where g.player_id = me.id and g.key = p_key;
  end if;
  return tango.game_json(saved);
end $$;

-- Starts a solved level again and keeps the best time. `p_board` is the puzzle as it starts.
create or replace function public.tango_replay(p_token text, p_key text, p_board text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  game tango.games;
begin
  perform tango.require_playable(me, p_key);
  if p_key like 'daily:%' then
    perform tango.fail(403, 'The daily puzzle can only be played once.');
  end if;
  if p_board is null or p_board !~ '^[012]{36}$' then
    perform tango.fail(400, 'That save is not valid.');
  end if;
  update tango.games g set board = p_board, elapsed_ms = 0, hints_used = 0, status = 'playing', updated_at = now()
  where g.player_id = me.id and g.key = p_key and g.status = 'solved'
  returning g.* into game;
  if game.key is null then
    perform tango.fail(400, 'Finish this level before playing it again.');
  end if;
  return tango.game_json(game);
end $$;

-- Everyone's best run at one puzzle, fastest first. Names only, never emails.
create or replace function public.tango_scores(p_token text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me tango.players := tango.player_of(p_token);
  result jsonb;
begin
  perform tango.require_playable(me, p_key);
  with ranked as (
    select row_number() over (order by g.best_ms, g.best_hints, g.player_id) as rank, p.name,
           g.best_ms as ms, coalesce(g.best_hints, 0) as hints, g.player_id = me.id as you
    from tango.games g join tango.players p on p.id = g.player_id
    where g.key = p_key and g.best_ms is not null and p.name is not null
  )
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(to_jsonb(r) order by r.rank) from ranked r where r.rank <= 10), '[]'::jsonb),
    'you', (select to_jsonb(r) from ranked r where r.you),
    'players', (select count(*) from ranked))
  into result;
  return result;
end $$;

create or replace function public.tango_friends(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform tango.admin_of(p_token);
  return tango.friends_json();
end $$;

create or replace function public.tango_invite(p_token text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := tango.norm_email(p_email);
begin
  perform tango.admin_of(p_token);
  if v_email is null then
    perform tango.fail(400, 'That doesn''t look like an email address.');
  end if;
  insert into tango.invites (email) values (v_email) on conflict do nothing;
  return tango.friends_json();
end $$;

-- Signs them out at once. Their times stay on the leaderboards.
create or replace function public.tango_remove_friend(p_token text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform tango.admin_of(p_token);
  delete from tango.invites i where i.email = tango.norm_email(p_email);
  return tango.friends_json();
end $$;

-- Only the website's functions may be called from outside, and only through Supabase's API roles.
do $$
declare
  fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'tango\_%'
  loop
    execute format('revoke all on function %s from public', fn);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('grant execute on function %s to anon, authenticated', fn);
    end if;
  end loop;
end $$;
