-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 하세요. (여러 번 실행해도 안전)

create or replace function public.tv_gen_code() returns text language plpgsql as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; r text := ''; i int;
begin
  for i in 1..6 loop r := r || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
  return r;
end $$;

create table if not exists public.tv_trips (
  id uuid primary key,
  owner uuid not null default auth.uid(),
  code text unique not null default public.tv_gen_code(),
  rev int not null default 1,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.tv_members (
  trip_id uuid not null references public.tv_trips(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null,
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create table if not exists public.tv_bans (
  trip_id uuid not null references public.tv_trips(id) on delete cascade,
  user_id uuid not null,
  primary key (trip_id, user_id)
);

-- 참여 수락 방식 (기본: 방장이 수락해야 참여됨)
alter table public.tv_trips add column if not exists approval boolean not null default true;
create table if not exists public.tv_requests (
  trip_id uuid not null references public.tv_trips(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text not null,
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

alter table public.tv_trips enable row level security;
alter table public.tv_members enable row level security;
alter table public.tv_bans enable row level security;
alter table public.tv_requests enable row level security;

create or replace function public.tv_is_member(tid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from tv_members where trip_id = tid and user_id = auth.uid()) $$;
create or replace function public.tv_is_owner(tid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from tv_trips where id = tid and owner = auth.uid()) $$;

-- 여행 만들면 만든 사람을 멤버로 자동 등록
create or replace function public.tv_add_owner_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into tv_members(trip_id, user_id, name) values (new.id, new.owner, coalesce(new.data->>'ownerName', '방장'));
  return new;
end $$;
drop trigger if exists tv_trg_add_owner on public.tv_trips;
create trigger tv_trg_add_owner after insert on public.tv_trips for each row execute function public.tv_add_owner_member();

drop policy if exists trips_select on public.tv_trips;
drop policy if exists trips_insert on public.tv_trips;
drop policy if exists trips_update on public.tv_trips;
drop policy if exists trips_delete on public.tv_trips;
create policy trips_select on public.tv_trips for select to authenticated using (owner = auth.uid() or public.tv_is_member(id));
create policy trips_insert on public.tv_trips for insert to authenticated with check (owner = auth.uid());
create policy trips_update on public.tv_trips for update to authenticated using (public.tv_is_member(id)) with check (public.tv_is_member(id));
create policy trips_delete on public.tv_trips for delete to authenticated using (owner = auth.uid());
-- 멤버는 내용(data/rev/updated_at)만 수정 가능. 코드·방장은 변경 불가
revoke update on public.tv_trips from authenticated;
grant update (data, rev, updated_at) on public.tv_trips to authenticated;

drop policy if exists members_select on public.tv_members;
drop policy if exists members_delete on public.tv_members;
create policy members_select on public.tv_members for select to authenticated using (public.tv_is_member(trip_id));
-- 본인은 나가기 가능(방장 제외). 강퇴는 tv_kick_member 함수로만
create policy members_delete on public.tv_members for delete to authenticated
  using (user_id = auth.uid() and not public.tv_is_owner(trip_id));

-- 초대코드로 참여 요청 (방장 수락이 필요하면 pending, 아니면 바로 joined)
drop function if exists public.tv_join_trip(text, text);
create or replace function public.tv_join_trip(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid; need boolean; nm text := left(trim(p_name), 30);
begin
  select id, approval into tid, need from tv_trips where code = upper(trim(p_code));
  if tid is null then raise exception 'invalid_code'; end if;
  if exists (select 1 from tv_bans where trip_id = tid and user_id = auth.uid()) then raise exception 'banned'; end if;
  if exists (select 1 from tv_members where trip_id = tid and user_id = auth.uid()) then
    return jsonb_build_object('status', 'joined', 'trip_id', tid);
  end if;
  if need then
    insert into tv_requests(trip_id, user_id, name) values (tid, auth.uid(), nm)
      on conflict (trip_id, user_id) do update set name = excluded.name;
    return jsonb_build_object('status', 'pending', 'trip_id', tid);
  end if;
  insert into tv_members(trip_id, user_id, name) values (tid, auth.uid(), nm);
  return jsonb_build_object('status', 'joined', 'trip_id', tid);
end $$;

-- 방장이 참여 요청 수락/거절
create or replace function public.tv_resolve_request(p_trip uuid, p_user uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if not tv_is_owner(p_trip) then raise exception 'not_owner'; end if;
  select name into nm from tv_requests where trip_id = p_trip and user_id = p_user;
  if nm is null then return; end if;
  if p_accept then
    insert into tv_members(trip_id, user_id, name) values (p_trip, p_user, nm) on conflict do nothing;
  end if;
  delete from tv_requests where trip_id = p_trip and user_id = p_user;
end $$;

-- 수락 필요 여부 설정 (방장만)
create or replace function public.tv_set_approval(p_trip uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tv_is_owner(p_trip) then raise exception 'not_owner'; end if;
  update tv_trips set approval = p_on where id = p_trip;
end $$;

-- 방장이 멤버 내보내기 (재참여 차단)
create or replace function public.tv_kick_member(p_trip uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tv_is_owner(p_trip) then raise exception 'not_owner'; end if;
  if p_user = auth.uid() then raise exception 'cannot_kick_self'; end if;
  delete from tv_members where trip_id = p_trip and user_id = p_user;
  delete from tv_requests where trip_id = p_trip and user_id = p_user;
  insert into tv_bans(trip_id, user_id) values (p_trip, p_user) on conflict do nothing;
end $$;

-- 초대코드 재발급 (방장만)
create or replace function public.tv_regen_code(p_trip uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not tv_is_owner(p_trip) then raise exception 'not_owner'; end if;
  update tv_trips set code = tv_gen_code() where id = p_trip returning code into c;
  return c;
end $$;

revoke all on function public.tv_join_trip, public.tv_kick_member, public.tv_regen_code, public.tv_resolve_request, public.tv_set_approval from public, anon;
grant execute on function public.tv_join_trip, public.tv_kick_member, public.tv_regen_code, public.tv_resolve_request, public.tv_set_approval to authenticated;

-- 테이블 접근 권한 (새 Supabase 프로젝트는 자동으로 부여하지 않음). 행 단위 접근은 위 RLS 정책이 제한합니다.
grant usage on schema public to authenticated;
grant select, insert, delete on public.tv_trips to authenticated;
grant select, delete on public.tv_members to authenticated;

-- 참여 요청: 요청한 본인과 방장만 조회, 본인은 요청 취소 가능
drop policy if exists requests_select on public.tv_requests;
drop policy if exists requests_delete on public.tv_requests;
create policy requests_select on public.tv_requests for select to authenticated using (user_id = auth.uid() or public.tv_is_owner(trip_id));
create policy requests_delete on public.tv_requests for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.tv_requests to authenticated;

-- 멤버 이름 변경 (방장은 누구든, 멤버는 본인만)
create or replace function public.tv_rename_member(p_trip uuid, p_user uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tv_is_owner(p_trip) or (p_user = auth.uid() and tv_is_member(p_trip))) then raise exception 'not_owner'; end if;
  if length(trim(p_name)) = 0 then raise exception 'invalid_name'; end if;
  update tv_members set name = left(trim(p_name), 30) where trip_id = p_trip and user_id = p_user;
end $$;
revoke all on function public.tv_rename_member from public, anon;
grant execute on function public.tv_rename_member to authenticated;

-- 신고 (읽기 정책 없음: 개발자가 Supabase 대시보드 Table Editor 에서만 확인)
create table if not exists public.tv_reports (
  id bigint generated always as identity primary key,
  trip_id uuid references public.tv_trips(id) on delete set null,
  reporter uuid not null default auth.uid(),
  reported_user uuid,
  reported_name text,
  reason text not null,
  detail text,
  created_at timestamptz not null default now()
);
alter table public.tv_reports enable row level security;

create or replace function public.tv_report(p_trip uuid, p_user uuid, p_name text, p_reason text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tv_is_member(p_trip) then raise exception 'not_member'; end if;
  if (select count(*) from tv_reports where reporter = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many';
  end if;
  insert into tv_reports(trip_id, reporter, reported_user, reported_name, reason, detail)
    values (p_trip, auth.uid(), p_user, left(coalesce(p_name, ''), 30), left(coalesce(p_reason, ''), 30), left(coalesce(p_detail, ''), 500));
end $$;

-- 내 데이터 전체 삭제 (내가 방장인 여행, 내 참여 정보, 익명 계정까지)
create or replace function public.tv_delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from tv_trips where owner = auth.uid();
  delete from tv_members where user_id = auth.uid();
  delete from tv_requests where user_id = auth.uid();
  delete from tv_bans where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.tv_report, public.tv_delete_my_data from public, anon;
grant execute on function public.tv_report, public.tv_delete_my_data to authenticated;
