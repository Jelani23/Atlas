-- Private, host-owned ESPN knowledge. No access from browser/anon clients.
begin;
create table if not exists public.fantasy_current (
  league_id bigint not null, season integer not null, revision text not null,
  observed_at timestamptz not null, snapshot jsonb not null,
  primary key (league_id, season),
  check (jsonb_typeof(snapshot) = 'object')
);
create table if not exists public.fantasy_history (
  league_id bigint not null, season integer not null, revision text not null,
  observed_at timestamptz not null, snapshot jsonb not null,
  primary key (league_id, season, revision)
);
create table if not exists public.fantasy_events (
  event_id text primary key, league_id bigint not null, season integer not null,
  detected_at timestamptz not null, kind text not null, record jsonb not null
);
create index if not exists fantasy_events_scope_time on public.fantasy_events(league_id, season, detected_at desc);
create index if not exists fantasy_history_scope_time on public.fantasy_history(league_id, season, observed_at desc);
create table if not exists public.fantasy_sync_state (
  league_id bigint not null, season integer not null, lease_owner text,
  lease_until timestamptz, last_attempt timestamptz, last_success timestamptz,
  failures integer not null default 0, last_error text,
  primary key (league_id, season)
);

create or replace function public.fantasy_acquire(p_league bigint, p_season integer, p_owner text)
returns boolean language plpgsql security invoker set search_path = public as $$
begin
  insert into fantasy_sync_state(league_id,season) values(p_league,p_season) on conflict do nothing;
  update fantasy_sync_state set lease_owner=p_owner, lease_until=now()+interval '3 minutes', last_attempt=now()
    where league_id=p_league and season=p_season and (lease_until is null or lease_until < now());
  return found;
end $$;

create or replace function public.fantasy_commit(p_league bigint, p_season integer, p_owner text,
  p_previous text, p_revision text, p_snapshot jsonb, p_events jsonb, p_archive boolean)
returns boolean language plpgsql security invoker set search_path = public as $$
declare old_revision text; old_time timestamptz; observed timestamptz; event jsonb;
begin
  perform 1 from fantasy_sync_state where league_id=p_league and season=p_season
    and lease_owner=p_owner and lease_until>now() for update;
  if not found then raise exception 'Fantasy sync lease expired'; end if;
  if (p_snapshot->>'leagueId')::bigint is distinct from p_league
    or (p_snapshot->>'season')::integer is distinct from p_season
    or p_snapshot->'coverage'->>'rostersComplete' is distinct from 'true'
    or jsonb_typeof(p_events) is distinct from 'array' then raise exception 'Invalid fantasy snapshot scope'; end if;
  observed := (p_snapshot->>'fetchedAt')::timestamptz;
  if observed is null or observed>now()+interval '5 minutes' then raise exception 'Invalid observed time'; end if;
  select revision,observed_at into old_revision,old_time from fantasy_current where league_id=p_league and season=p_season for update;
  if old_revision is distinct from p_previous or (old_time is not null and observed<=old_time) then
    raise exception 'Fantasy snapshot superseded';
  end if;
  insert into fantasy_current values(p_league,p_season,p_revision,observed,p_snapshot)
    on conflict(league_id,season) do update set revision=excluded.revision,observed_at=excluded.observed_at,snapshot=excluded.snapshot;
  if p_archive or old_revision is null then
    insert into fantasy_history values(p_league,p_season,p_revision,observed,p_snapshot) on conflict do nothing;
  end if;
  for event in select value from jsonb_array_elements(p_events) loop
    insert into fantasy_events values(event->>'id',p_league,p_season,observed,event->>'kind',event) on conflict do nothing;
  end loop;
  update fantasy_sync_state set last_success=observed,failures=0,last_error=null,lease_owner=null,lease_until=null
    where league_id=p_league and season=p_season;
  return true;
end $$;

create or replace function public.fantasy_fail(p_league bigint, p_season integer, p_owner text, p_error text)
returns void language sql security invoker set search_path = public as $$
  update fantasy_sync_state set failures=failures+1,last_error=left(p_error,100),lease_owner=null,lease_until=null
  where league_id=p_league and season=p_season and lease_owner=p_owner;
$$;

alter table public.fantasy_current enable row level security;
alter table public.fantasy_history enable row level security;
alter table public.fantasy_events enable row level security;
alter table public.fantasy_sync_state enable row level security;
revoke all on public.fantasy_current,public.fantasy_history,public.fantasy_events,public.fantasy_sync_state from public,anon,authenticated;
grant select,insert,update on public.fantasy_current,public.fantasy_history,public.fantasy_events,public.fantasy_sync_state to service_role;
revoke all on function public.fantasy_acquire(bigint,integer,text),public.fantasy_commit(bigint,integer,text,text,text,jsonb,jsonb,boolean),public.fantasy_fail(bigint,integer,text,text) from public,anon,authenticated;
grant execute on function public.fantasy_acquire(bigint,integer,text),public.fantasy_commit(bigint,integer,text,text,text,jsonb,jsonb,boolean),public.fantasy_fail(bigint,integer,text,text) to service_role;
commit;
