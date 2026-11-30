'use strict';
// Supabase REST 최소 클라이언트 (익명 로그인 + PostgREST). 라이브러리 없이 fetch만 사용.
const CFG = window.TRAVEL_CONFIG || {};
const cloudOn = !!(CFG.url && CFG.key);
let session = null;
try { session = JSON.parse(localStorage.getItem('travel-session') || 'null'); } catch {}
const setSession = s => { session = s; localStorage.setItem('travel-session', JSON.stringify(s)); };
const META = ['cloud', 'rev', 'code', 'owner', 'synced', 'pending', 'approval'];
const strip = t => { const d = {...t}; META.forEach(k => delete d[k]); return d; };

async function ensureSession() {
  if (!session) {
    const r = await fetch(CFG.url + '/auth/v1/signup', {method: 'POST', headers: {apikey: CFG.key, 'Content-Type': 'application/json'}, body: '{}'});
    if (!r.ok) throw new Error('auth');
    setSession(await r.json());
  } else if (session.expires_at * 1000 < Date.now() + 60000) {
    const r = await fetch(CFG.url + '/auth/v1/token?grant_type=refresh_token', {method: 'POST', headers: {apikey: CFG.key, 'Content-Type': 'application/json'}, body: JSON.stringify({refresh_token: session.refresh_token})});
    if (!r.ok) throw new Error('refresh');   // 기존 신원을 잃지 않도록 새 익명 계정을 만들지 않음
    setSession(await r.json());
  }
}
async function api(path, opts = {}) {
  await ensureSession();
  const r = await fetch(CFG.url + path, {...opts, headers: {apikey: CFG.key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json', ...opts.headers}});
  if (!r.ok) { let m = ''; try { m = (await r.json()).message || ''; } catch {} const e = new Error(m || 'http ' + r.status); e.code = m; throw e; }
  return r.status === 204 ? null : r.json().catch(() => null);
}
const myId = () => session?.user?.id;
const rpc = (fn, args) => api('/rest/v1/rpc/' + fn, {method: 'POST', body: JSON.stringify(args)});
const cloudGet = id => api(`/rest/v1/tv_trips?id=eq.${id}&select=*`);
const cloudMembers = id => api(`/rest/v1/tv_members?trip_id=eq.${id}&select=user_id,name&order=joined_at`);
const cloudCreate = (t, ownerName) => api('/rest/v1/tv_trips', {method: 'POST', headers: {Prefer: 'return=representation'}, body: JSON.stringify({id: t.id, data: {...strip(t), ownerName}})});
const cloudPush = (t, data) => api(`/rest/v1/tv_trips?id=eq.${t.id}&rev=eq.${t.rev}`, {method: 'PATCH', headers: {Prefer: 'return=representation'}, body: JSON.stringify({data, rev: t.rev + 1, updated_at: new Date().toISOString()})});
const cloudDelete = id => api(`/rest/v1/tv_trips?id=eq.${id}`, {method: 'DELETE'});
const cloudRequests = id => api(`/rest/v1/tv_requests?trip_id=eq.${id}&select=user_id,name&order=created_at`);
const cloudLeave = id => api(`/rest/v1/tv_members?trip_id=eq.${id}&user_id=eq.${myId()}`, {method: 'DELETE'});

// 이름 목록 / id 기준 병합 (충돌 시 로컬 우선, 삭제는 반영되지 않을 수 있음)
const names = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);
function merge(local, remote) {
  const out = {...remote, ...local};
  out.members = [...new Set([...names(remote.members), ...names(local.members)])].join(', ');
  for (const k of ['items', 'todos', 'expenses']) {
    const m = new Map((remote[k] || []).map(x => [x.id, x]));
    (local[k] || []).forEach(x => m.set(x.id, x));
    out[k] = [...m.values()];
  }
  return out;
}
function applyRemote(t, row) {
  Object.keys(strip(t)).forEach(k => delete t[k]);
  const {ownerName, ...d} = row.data; Object.assign(t, d);
  t.cloud = true; t.rev = row.rev; t.code = row.code; t.owner = row.owner === myId(); t.approval = row.approval !== false; t.synced = JSON.stringify(strip(t));
}
function fromRow(row) { const t = {}; applyRemote(t, row); return t; }

// 내가 보낸 참여 요청(승인 대기) 관리
const pendingList = () => { try { return JSON.parse(localStorage.getItem('travel-pending') || '[]'); } catch { return []; } };
const setPending = l => localStorage.setItem('travel-pending', JSON.stringify(l));
async function syncPending() {
  let changed = false;
  for (const p of pendingList()) {
    const rows = await cloudGet(p.id);
    if (rows?.length) {                                   // 수락됨
      if (!db.trips.some(x => x.id === p.id)) {
        const t = fromRow(rows[0]);
        if (!names(t.members).includes(p.name)) t.members = [t.members, p.name].filter(Boolean).join(', ');
        db.trips.push(t); toast('참여가 수락됐어요: ' + t.name);
      }
      setPending(pendingList().filter(x => x.id !== p.id)); changed = true; continue;
    }
    const rq = await api(`/rest/v1/tv_requests?trip_id=eq.${p.id}&select=trip_id`);
    if (!rq?.length) { setPending(pendingList().filter(x => x.id !== p.id)); toast('참여 요청이 거절됐어요'); changed = true; }
  }
  return changed;
}

let syncing = false, timer = null;
function scheduleSync() { if (!cloudOn) return; clearTimeout(timer); timer = setTimeout(syncAll, 1000); }
// 반환: 화면을 다시 그려야 하면 true
async function syncAll() {
  if (!cloudOn || syncing || (!db.trips.some(t => t.cloud) && !pendingList().length)) return false;
  syncing = true; let changed = false;
  try {
    changed = await syncPending();
    for (const t of db.trips.filter(x => x.cloud)) {
      if (t.owner) { try { const rq = await cloudRequests(t.id); if (rq.length !== (t.pending || 0)) { t.pending = rq.length; changed = true; } } catch {} }
      const cur = JSON.stringify(strip(t));
      if (cur !== t.synced) {
        const res = await cloudPush(t, {...strip(t), ownerName: undefined});
        if (res?.length) { t.rev = res[0].rev; t.synced = cur; continue; }
      }
      const rows = await cloudGet(t.id);
      if (!rows?.length) { db.trips = db.trips.filter(x => x !== t); if (state.trip === t.id) state.trip = null; toast('여행에서 나가졌거나 삭제됐어요: ' + t.name); changed = true; continue; }
      const row = rows[0];
      if (cur !== t.synced) {            // 충돌: 병합 후 다음 주기에 다시 push
        const merged = merge(strip(t), row.data); const {ownerName, ...md} = merged;
        applyRemote(t, row); const base = t.synced; Object.assign(t, md); t.synced = base; changed = true;
      } else if (row.rev !== t.rev || row.code !== t.code) { applyRemote(t, row); changed = true; }
    }
  } catch (e) { /* 오프라인 등: 다음 주기에 재시도 */ }
  syncing = false;
  if (changed) { localStorage.setItem(KEY, JSON.stringify(db)); }
  return changed;
}
