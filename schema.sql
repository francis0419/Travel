-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 하세요. (여러 번 실행해도 안전)

create or replace function public.gen_code() returns text language plpgsql as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; r text := ''; i int;
begin
  for i in 1..6 loop r := r || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
  return r;
end $$;

create table if not exists public.trips (
  id uuid primary key,
  owner uuid not null default auth.uid(),
  code text unique not null default public.gen_code(),
  rev int not null default 1,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create table if not exists public.trip_bans (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null,
  primary key (trip_id, user_id)
);

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_bans enable row level security;

create or replace function public.is_member(tid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = tid and user_id = auth.uid()) $$;
create or replace function public.is_owner(tid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from trips where id = tid and owner = auth.uid()) $$;

-- 여행 만들면 만든 사람을 멤버로 자동 등록
create or replace function public.add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into trip_members(trip_id, user_id, name) values (new.id, new.owner, coalesce(new.data->>'ownerName', '방장'));
  return new;
end $$;
drop trigger if exists trg_add_owner on public.trips;
create trigger trg_add_owner after insert on public.trips for each row execute function public.add_owner_member();

drop policy if exists trips_select on public.trips;
drop policy if exists trips_insert on public.trips;
drop policy if exists trips_update on public.trips;
drop policy if exists trips_delete on public.trips;
create policy trips_select on public.trips for select to authenticated using (owner = auth.uid() or public.is_member(id));
create policy trips_insert on public.trips for insert to authenticated with check (owner = auth.uid());
create policy trips_update on public.trips for update to authenticated using (public.is_member(id)) with check (public.is_member(id));
create policy trips_delete on public.trips for delete to authenticated using (owner = auth.uid());
-- 멤버는 내용(data/rev/updated_at)만 수정 가능. 코드·방장은 변경 불가
revoke update on public.trips from authenticated;
grant update (data, rev, updated_at) on public.trips to authenticated;

drop policy if exists members_select on public.trip_members;
drop policy if exists members_delete on public.trip_members;
create policy members_select on public.trip_members for select to authenticated using (public.is_member(trip_id));
-- 본인은 나가기 가능(방장 제외). 강퇴는 kick_member 함수로만
create policy members_delete on public.trip_members for delete to authenticated
  using (user_id = auth.uid() and not public.is_owner(trip_id));

-- 초대코드로 참여
create or replace function public.join_trip(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  select id into tid from trips where code = upper(trim(p_code));
  if tid is null then raise exception 'invalid_code'; end if;
  if exists (select 1 from trip_bans where trip_id = tid and user_id = auth.uid()) then raise exception 'banned'; end if;
  insert into trip_members(trip_id, user_id, name) values (tid, auth.uid(), left(trim(p_name), 30))
    on conflict (trip_id, user_id) do update set name = excluded.name;
  return tid;
end $$;

-- 방장이 멤버 내보내기 (재참여 차단)
create or replace function public.kick_member(p_trip uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner(p_trip) then raise exception 'not_owner'; end if;
  if p_user = auth.uid() then raise exception 'cannot_kick_self'; end if;
  delete from trip_members where trip_id = p_trip and user_id = p_user;
  insert into trip_bans(trip_id, user_id) values (p_trip, p_user) on conflict do nothing;
end $$;

-- 초대코드 재발급 (방장만)
create or replace function public.regen_code(p_trip uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_owner(p_trip) then raise exception 'not_owner'; end if;
  update trips set code = gen_code() where id = p_trip returning code into c;
  return c;
end $$;

revoke all on function public.join_trip, public.kick_member, public.regen_code from public, anon;
grant execute on function public.join_trip, public.kick_member, public.regen_code to authenticated;
