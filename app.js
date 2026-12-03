'use strict';
const KEY = 'travel-planner-v1';
const VERSION = 'r7 · 2026-11-30';
let db = JSON.parse(localStorage.getItem(KEY) || '{"trips":[]}');
const save = () => { localStorage.setItem(KEY, JSON.stringify(db)); if (typeof scheduleSync === 'function') scheduleSync(); if (typeof syncNativeReminders === 'function') syncNativeReminders(); };
const myName = () => localStorage.getItem('travel-me') || '';
const blockedIds = () => { try { return JSON.parse(localStorage.getItem('travel-blocked') || '[]'); } catch { return []; } };
const setBlocked = l => localStorage.setItem('travel-blocked', JSON.stringify(l));
const isBlocked = id => !!id && blockedIds().includes(id);
const author = () => (typeof myId === 'function' && myId()) || '';
const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => new Date(d + 'T00:00:00').toLocaleDateString('ko-KR', {month:'long', day:'numeric', weekday:'short'});
const days = t => { const out = [], e = new Date(t.end + "T00:00:00Z"); for (let d = new Date(t.start + "T00:00:00Z"); d <= e && out.length < 60; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const localToday = () => { const n = new Date(); return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0"); };
const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; setTimeout(() => t.hidden = true, 2200); };
let state = {trip: null, tab: 'plan', day: null};

function sheet(html, onsubmit) {
  const s = $('#sheet'); s.innerHTML = `<form class="panel">${html}</form>`; s.hidden = false;
  const f = s.firstChild;
  f.onsubmit = e => { e.preventDefault(); const r = onsubmit(Object.fromEntries(new FormData(f))); if (r !== false) { buzz('ok'); closeSheet(); } };
  f.querySelector('[data-cancel]')?.addEventListener('click', closeSheet);
  s.onclick = e => { if (e.target === s) closeSheet(); };
  return f;
}
const closeSheet = () => { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; };
const actions = (extra = '') => `<div class="actions">${extra}<button type="button" class="btn ghost" data-cancel>취소</button><button class="btn">저장</button></div>`;

function render() {
  const t = db.trips.find(x => x.id === state.trip);
  $('#back').hidden = !t;
  $('#title').textContent = t ? t.name : '✈️ 같이가자';
  t ? renderTrip(t) : renderList();
}

function renderList() {
  const v = $('#view');
  const trips = [...db.trips].sort((a, b) => a.start.localeCompare(b.start));
  const pend = typeof pendingList === 'function' ? pendingList() : [];
  v.innerHTML = (trips.length ? '' : '<p><button class="btn ghost" id="join">🔑 초대코드로 참여</button></p>')
    + pend.map(p => `<div class="card"><b>⏳ 승인 대기 중</b><div class="mut">초대코드 ${esc(p.code)} · 방장이 수락하면 여행이 나타나요</div><p><button class="btn ghost" data-cancelreq="${esc(p.id)}">요청 취소</button></p></div>`).join('')
    + (trips.length ? trips.map(t => `<div class="card trip" data-id="${t.id}"><h3>${esc(t.name)}${t.cloud ? ' <span class="who">👥 공유중</span>' : ''}${t.pending ? ` <span class="who">🔔 참여 요청 ${t.pending}</span>` : ''}</h3>
    <div class="mut">📍 ${esc(t.dest || '목적지 미정')} · ${fmt(t.start)} ~ ${fmt(t.end)}</div>
    <div class="mut">👥 ${esc(t.members || '혼자')}</div></div>`).join('')
    : '<div class="empty">아직 여행이 없어요.<br>+ 버튼으로 첫 여행을 만들어보세요!</div>')
    + '<button class="btn fab" id="add" aria-label="새 여행">+</button>';
  v.querySelectorAll('.trip').forEach(el => el.onclick = () => { state = {trip: el.dataset.id, tab: 'plan', day: null}; render(); });
  $('#add').onclick = () => editTrip();
  v.insertAdjacentHTML('beforeend', `<p class="mut" style="text-align:center">같이가자 ${VERSION}</p>`);
  $('#join')?.addEventListener('click', () => joinSheet());
  v.querySelectorAll('[data-cancelreq]').forEach(b => b.onclick = async () => { try { await api(`/rest/v1/tv_requests?trip_id=eq.${b.dataset.cancelreq}&user_id=eq.${myId()}`, {method: 'DELETE'}); } catch {} setPending(pendingList().filter(x => x.id !== b.dataset.cancelreq)); render(); });
}

function editTrip(t) {
  const today = localToday();
  sheet(`<h2>${t ? '여행 수정' : '새 여행'}</h2>
    <label>여행 이름</label><input name="name" required value="${esc(t?.name)}" placeholder="예: 제주 가족여행">
    <label>목적지</label><input name="dest" value="${esc(t?.dest)}" placeholder="예: 제주도">
    <div class="row"><div><label>출발</label><input type="date" name="start" required value="${t?.start || today}"></div>
    <div><label>도착</label><input type="date" name="end" required value="${t?.end || today}"></div></div>
    <label>함께하는 사람 (쉼표로 구분)</label><input name="members" value="${esc(t?.members)}" placeholder="엄마, 아빠, 민수">
    ${actions(t ? '<button type="button" class="btn danger" id="del">삭제</button>' : '')}`, d => {
    if (d.end < d.start) { toast('도착일이 출발일보다 빠릅니다'); return false; }
    if (t) Object.assign(t, d); else { const n = {id: uid(), items: [], todos: [], ...d}; db.trips.push(n); state = {trip: n.id, tab: 'plan', day: null}; }
    save(); render();
  });
  $('#del')?.addEventListener('click', async () => {
    const msg = !t.cloud ? '이 여행을 삭제할까요?' : t.owner ? '이 여행을 삭제하면 모든 멤버에게서도 사라집니다. 삭제할까요?' : '이 여행에서 나갈까요?';
    if (!confirm(msg)) return;
    try { if (t.cloud) await (t.owner ? cloudDelete(t.id) : cloudLeave(t.id)); } catch { toast('서버 연결에 실패했어요. 잠시 후 다시 시도하세요'); return; }
    db.trips = db.trips.filter(x => x !== t); state.trip = null; save(); closeSheet(); render();
  });
}

function renderTrip(t) {
  const ds = days(t); if (!state.day || !ds.includes(state.day)) state.day = ds[0];
  const v = $('#view');
  const tab = (k, l) => `<button class="${state.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`;
  let body = '';
  if (state.tab === 'plan') {
    const items = t.items.filter(i => i.date === state.day && !isBlocked(i.by)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    body = `<div class="tabs">${ds.map((d, i) => `<button class="${d === state.day ? 'on' : ''}" data-day="${d}">${i + 1}일차 · ${fmt(d)}</button>`).join('')}</div>
      <form id="qa" class="row" style="margin-bottom:10px"><input id="qain" placeholder="빠른 입력  예) 09:00 호이아나 출발" autocomplete="off" enterkeyhint="done"><button class="btn" style="flex:none">추가</button></form>
      <div class="card">${items.length ? items.map(i => `<div class="item" data-item="${i.id}"><div class="time">${esc(i.time) || '--:--'}</div>
      <div class="body"><b>${esc(i.title)}</b>${i.place ? `<a href="#" data-map="${esc(i.place)}">🗺️ ${esc(i.place)}</a>` : ''}${i.remind ? '<span class="who">🔔 알림</span>' : ''}
      ${i.note ? `<div class="mut">${esc(i.note)}</div>` : ''}${i.who ? `<span class="who">👤 ${esc(i.who)}</span>` : ''}</div></div>`).join('')
      : '<div class="empty">이 날의 일정이 없어요</div>'}</div><p><button class="btn ghost" id="bulkp">📋 여러 일정 붙여넣기</button>${items.filter(i => i.place).length ? ' <button class="btn ghost" id="route">🧭 이 날 동선 지도로 보기</button>' : ''}</p><button class="btn fab" id="add">+</button>`;
  } else if (state.tab === 'exp') {
    body = expenseView(t);
  } else {
    body = `<div class="card"><form id="tf" class="row"><input name="t" placeholder="준비물 추가 (예: 여권)" required><button class="btn" style="flex:none">추가</button></form>
      ${t.todos.filter(x => !isBlocked(x.by)).map(x => `<div class="chk ${x.done ? 'done' : ''}"><input type="checkbox" data-todo="${x.id}" ${x.done ? 'checked' : ''}><span>${esc(x.text)}</span><button class="x" data-rm="${x.id}">×</button></div>`).join('')}</div>`;
  }
  v.innerHTML = `${t.owner && t.pending ? `<div class="card"><b>🔔 참여 요청 ${t.pending}건</b><p><button class="btn" id="reqs">확인하고 수락하기</button></p></div>` : ''}<div class="card"><div class="mut">📍 ${esc(t.dest || '목적지 미정')} · ${fmt(t.start)} ~ ${fmt(t.end)}<br>👥 ${esc(t.members || '혼자')}</div><p style="margin:10px 0 0"><button class="btn ghost" id="inv">👥 ${t.cloud ? '멤버·초대코드' : '친구 초대하기'}</button></p></div>
    <div class="tabs">${tab('plan', '📅 일정')}${tab('exp', '💸 정산')}${tab('todo', '🎒 준비물')}</div>${body}`;
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { buzz(); state.tab = b.dataset.tab; render(); });
  v.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { buzz(); state.day = b.dataset.day; render(); });
  v.querySelectorAll('[data-item]').forEach(b => b.onclick = () => editItem(t, t.items.find(i => i.id === b.dataset.item)));
  $('#reqs')?.addEventListener('click', () => membersSheet(t));
  $('#bulk')?.addEventListener('click', () => bulkExpenses(t));
  $('#bulkp')?.addEventListener('click', () => bulkSchedule(t));
  $('#qa')?.addEventListener('submit', e => {
    e.preventDefault();
    const r = parseSchedule($('#qain').value, t, state.day);
    if (r.error) return toast(r.error);
    if (!r.items.length) return toast('일정 내용을 입력하세요');
    t.items.push(...r.items); state.day = r.items[r.items.length - 1].date; save(); render(); $('#qain')?.focus();
  });
  $('#inv')?.addEventListener('click', () => t.cloud ? membersSheet(t) : shareTrip(t));
  $('#add')?.addEventListener('click', () => state.tab === 'exp' ? editExpense(t) : editItem(t));
  v.querySelectorAll('[data-map]').forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); showMap(a.dataset.map); });
  $('#route')?.addEventListener('click', () => {
    const ps = t.items.filter(i => i.date === state.day && i.place).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')).map(i => i.place);
    const q = encodeURIComponent;
    const url = ps.length === 1 ? 'https://www.google.com/maps/search/?api=1&query=' + q(ps[0])
      : 'https://www.google.com/maps/dir/?api=1&origin=' + q(ps[0]) + '&destination=' + q(ps[ps.length - 1]) + (ps.length > 2 ? '&waypoints=' + ps.slice(1, -1).map(q).join('%7C') : '');
    open(url, '_blank', 'noopener');
  });
  v.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => editExpense(t, t.expenses.find(x => x.id === b.dataset.exp)));
  $('#perm')?.addEventListener('click', async () => { await askNotify(); render(); });
  $('#tf')?.addEventListener('submit', e => { e.preventDefault(); t.todos.push({id: uid(), by: author(), text: new FormData(e.target).get('t'), done: false}); save(); render(); });
  v.querySelectorAll('[data-todo]').forEach(c => c.onchange = () => { buzz(); const x = t.todos.find(y => y.id === c.dataset.todo); x.done = c.checked; save(); render(); });
  v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { t.todos = t.todos.filter(y => y.id !== b.dataset.rm); save(); render(); });
}

function editItem(t, i) {
  sheet(`<h2>${i ? '일정 수정' : '일정 추가'}</h2>
    <div class="row"><div><label>날짜</label><select name="date">${days(t).map(d => `<option value="${d}" ${(i?.date || state.day) === d ? 'selected' : ''}>${fmt(d)}</option>`).join('')}</select></div>
    <div><label>시간</label><input type="time" name="time" value="${i?.time || ''}"></div></div>
    <label>할 일</label><input name="title" required value="${esc(i?.title)}" placeholder="예: 성산일출봉 등반">
    <label>장소 (지도 링크 자동 생성)</label><input name="place" value="${esc(i?.place)}">
    <label>담당/참여자</label><input name="who" value="${esc(i?.who)}" placeholder="예: 민수">
    <label>알림</label><select name="remind">${[['', '없음'], ['0', '정각'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전'], ['1440', '하루 전']].map(([v, l]) => `<option value="${v}" ${String(i?.remind ?? '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label>메모</label><textarea name="note" rows="2">${esc(i?.note)}</textarea>
    ${actions(i ? '<button type="button" class="btn danger" id="del">삭제</button>' : '')}`, d => {
    if (d.remind !== '' && !d.time) { toast('알림을 쓰려면 시간을 입력하세요'); return false; }
    if (i) Object.assign(i, d); else t.items.push({id: uid(), by: author(), ...d});
    if (d.remind !== '') askNotify();
    state.day = d.date; save(); render();
  });
  $('#del')?.addEventListener('click', () => { t.items = t.items.filter(x => x !== i); save(); closeSheet(); render(); });
}

// ---------- 메뉴 / 설정 / 초대 / 내보내기 ----------
const errMsg = e => ({invalid_code: '초대코드가 올바르지 않아요', banned: '이 여행에는 참여할 수 없어요', not_owner: '방장만 할 수 있어요', not_member: '여행 멤버만 할 수 있어요', too_many: '신고가 너무 많아요. 잠시 후 다시 시도하세요'}[e.code] || '서버 연결에 실패했어요. 잠시 후 다시 시도하세요');
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { prompt('복사해서 사용하세요', text); } };

function menu() {
  const t = db.trips.find(x => x.id === state.trip);
  sheet(`<h2>메뉴</h2>
    ${t ? `<p><button type="button" class="btn" id="invite">👥 ${t.cloud ? '멤버·초대코드' : '멤버 초대하기'}</button></p><p><button type="button" class="btn ghost" id="edit">✏️ 여행 정보 수정</button></p>
    <p><button type="button" class="btn ghost" id="csv">📄 일정·정산 CSV 내보내기</button></p>
    ${t.cloud ? '<p><button type="button" class="btn ghost" id="rep">🚩 이 여행 신고하기</button></p>' : ''}` : '<p><button type="button" class="btn" id="join2">🔑 초대코드로 참여</button></p>'}
    <p><button type="button" class="btn ghost" id="exp">⬇️ 전체 백업(JSON)</button></p>
    <p><button type="button" class="btn ghost" id="imp">⬆️ 백업 불러오기</button></p>
    <p><button type="button" class="btn ghost" id="set">⚙️ 설정</button></p>
    <p><a class="btn ghost" href="guide.html" style="text-decoration:none">📖 사용 설명서</a></p>
    <div class="actions"><button type="button" class="btn ghost" data-cancel>닫기</button></div>`, () => {});
  $('#invite')?.addEventListener('click', () => t.cloud ? membersSheet(t) : shareTrip(t));
  $('#join2')?.addEventListener('click', () => joinSheet());
  $('#edit')?.addEventListener('click', () => { closeSheet(); editTrip(t); });
  $('#csv')?.addEventListener('click', () => { exportCsv(t); closeSheet(); });
  $('#rep')?.addEventListener('click', () => reportSheet(t, null, ''));
  $('#set').onclick = settingsSheet;
  $('#exp').onclick = () => { download('travel-backup.json', JSON.stringify(db), 'application/json'); closeSheet(); };
  $('#imp').onclick = () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json'; f.onchange = async () => { try { const n = JSON.parse(await f.files[0].text()); if (!Array.isArray(n.trips)) throw 0; n.trips.forEach(x => { if (!db.trips.some(y => y.id === x.id)) db.trips.push(x); }); save(); closeSheet(); render(); toast('불러왔어요'); } catch { toast('올바른 백업 파일이 아니에요'); } }; f.click(); };
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
function exportCsv(t) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = [['[일정]'], ['날짜', '시간', '할 일', '장소', '담당', '메모']];
  [...t.items].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).forEach(i => rows.push([i.date, i.time, i.title, i.place, i.who, i.note]));
  rows.push([], ['[지출]'], ['항목', '금액', '결제', '부담자']);
  (t.expenses || []).forEach(e => rows.push([e.title, e.amount, e.payer, e.split.join(' / ')]));
  const {out} = settle(t);
  rows.push([], ['[정산]'], ['보내는 사람', '받는 사람', '금액']); out.forEach(o => rows.push([o.from, o.to, o.amt]));
  download(t.name + '.csv', '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}

function settingsSheet() {
  sheet(`<h2>⚙️ 설정</h2>
    <label>내 이름 (여행 멤버에게 보이는 이름)</label><input name="me" required maxlength="20" value="${esc(myName())}" placeholder="예: 민수">
    <p class="mut">${cloudOn ? '✅ 서버 연결 설정됨 (초대코드 사용 가능)' : '⚠️ 서버가 설정되지 않아 초대코드를 쓸 수 없어요. config.js에 Supabase 주소와 키를 입력해야 합니다.'}</p>
    <p class="mut">앱 버전 ${VERSION}</p>
    <p class="mut"><a href="privacy.html">개인정보 처리방침</a> · <a href="terms.html">이용약관</a> · <a href="delete-account.html">계정 삭제 안내</a></p>
    <p class="mut">문의·신고: <a href="mailto:francis@cpventures.net">francis@cpventures.net</a></p>
    <p><button type="button" class="btn ghost" id="hard">🔄 최신 버전으로 새로고침</button></p>
    <p><button type="button" class="btn danger" id="wipe">🗑 내 데이터 모두 삭제</button></p>
    ${actions()}`, d => { localStorage.setItem('travel-me', d.me.trim()); toast('저장했어요'); });
  $('#wipe')?.addEventListener('click', deleteAllSheet);
  $('#hard')?.addEventListener('click', async () => {
    try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch {}
    location.reload();
  });
}
// 이름이 없으면 먼저 받고 이어서 실행
function needName(next) {
  if (myName()) return next(myName());
  sheet(`<h2>내 이름</h2><p class="mut">여행 멤버에게 이 이름으로 보입니다.</p><label>이름</label><input name="me" required maxlength="20" placeholder="예: 민수">${actions()}`, d => { localStorage.setItem('travel-me', d.me.trim()); setTimeout(() => next(d.me.trim()), 0); });
}

function shareTrip(t) {
  if (!cloudOn) return settingsSheet();
  needName(name => sheet(`<h2>멤버 초대하기</h2><p>이 여행을 서버에 올리고 <b>초대코드</b>를 만듭니다. 코드를 아는 사람은 일정·정산을 함께 보고 편집할 수 있어요.</p>
    <p class="mut">방장은 나(${esc(name)})이고, 언제든 멤버를 내보낼 수 있어요.</p>${actions().replace('저장', '코드 만들기')}`, () => {
    (async () => {
      try {
        const oldId = t.id; if (!/^[0-9a-f-]{36}$/.test(t.id)) t.id = crypto.randomUUID();
        if (!(t.members || '').split(',').map(x => x.trim()).includes(name)) t.members = [t.members, name].filter(Boolean).join(', ');
        const rows = await cloudCreate(t, name);
        if (state.trip === oldId) state.trip = t.id;
        applyRemote(t, rows[0]); save(); render(); membersSheet(t);
      } catch (e) { toast(errMsg(e)); }
    })();
    return true;
  }));
}

async function membersSheet(t) {
  sheet(`<h2>👥 멤버·초대코드</h2>
    <div class="card" style="text-align:center"><div class="mut">초대코드</div><div class="code" id="code">${esc(t.code)}</div>
    <button type="button" class="btn ghost" id="cc">코드 복사</button> <button type="button" class="btn ghost" id="cl">초대 링크 복사</button>
    ${t.owner ? '<div style="margin-top:8px"><button type="button" class="btn ghost" id="rc">🔄 코드 재발급</button></div>' : ''}</div>
    ${t.owner ? `<div class="chk"><input type="checkbox" id="appr" ${t.approval !== false ? 'checked' : ''}><span>참여할 때 내가 수락해야 함</span></div><div id="rlist"></div>` : ''}
    <b>멤버</b><div id="mlist" class="mut">불러오는 중…</div>
    <div class="actions"><button type="button" class="btn ghost" data-cancel>닫기</button></div>`, () => {});
  const link = () => location.origin + location.pathname + '#join=' + t.code;
  $('#cc').onclick = () => copy(t.code, '코드를 복사했어요');
  $('#cl').onclick = async () => { const nsh = isNative && window.Capacitor.Plugins?.Share; if (nsh) { try { await nsh.share({title: t.name, text: t.name + ' 여행에 초대합니다. 초대코드: ' + t.code, url: link(), dialogTitle: '초대하기'}); } catch {} return; } if (navigator.share) { try { await navigator.share({title: t.name, text: t.name + ' 여행에 초대합니다. 초대코드: ' + t.code, url: link()}); } catch {} return; } copy(link(), '초대 링크를 복사했어요'); };
  $('#rc')?.addEventListener('click', async () => { if (!confirm('기존 코드는 더 이상 쓸 수 없게 됩니다. 재발급할까요?')) return; try { t.code = await rpc('tv_regen_code', {p_trip: t.id}); save(); $('#code').textContent = t.code; toast('새 코드를 발급했어요'); } catch (e) { toast(errMsg(e)); } });
  $('#appr')?.addEventListener('change', async e => { try { await rpc('tv_set_approval', {p_trip: t.id, p_on: e.target.checked}); t.approval = e.target.checked; save(); toast(e.target.checked ? '수락해야 참여할 수 있어요' : '코드만 있으면 바로 참여해요'); } catch (er) { e.target.checked = !e.target.checked; toast(errMsg(er)); } });
  const loadReq = async () => {
    const box = $('#rlist'); if (!box) return;
    try {
      const rq = await cloudRequests(t.id); t.pending = rq.length;
      box.innerHTML = rq.length ? '<b>🔔 참여 요청</b>' + rq.map(r => `<div class="item"><div class="body"><b>${esc(r.name)}</b></div><button type="button" class="btn" data-ok="${esc(r.user_id)}">수락</button> <button type="button" class="btn ghost" data-no="${esc(r.user_id)}">거절</button></div>`).join('') : '';
      const act = (attr, accept) => box.querySelectorAll(`[${attr}]`).forEach(b => b.onclick = async () => { try { await rpc('tv_resolve_request', {p_trip: t.id, p_user: b.getAttribute(attr), p_accept: accept}); toast(accept ? '수락했어요' : '거절했어요'); loadReq(); load(); } catch (er) { toast(errMsg(er)); } });
      act('data-ok', true); act('data-no', false);
    } catch { box.textContent = ''; }
  };
  const load = async () => {
    try {
      const ms = await cloudMembers(t.id), box = $('#mlist'); if (!box) return;
      box.innerHTML = ms.map(m => `<div class="item"><div class="body"><b>${esc(m.name)}${m.user_id === myId() ? ' (나)' : ''}</b></div>${t.owner || m.user_id === myId() ? `<button type="button" class="btn ghost" data-ren="${esc(m.user_id)}" data-name="${esc(m.name)}">이름 변경</button>` : ''} ${m.user_id !== myId() ? `<button type="button" class="btn ghost" data-rep="${esc(m.user_id)}" data-name="${esc(m.name)}">신고</button> ${isBlocked(m.user_id) ? `<button type="button" class="btn ghost" data-unblock="${esc(m.user_id)}">차단 해제</button>` : `<button type="button" class="btn ghost" data-block="${esc(m.user_id)}" data-name="${esc(m.name)}">차단</button>`}` : ''} ${t.owner && m.user_id !== myId() ? `<button type="button" class="btn danger" data-kick="${esc(m.user_id)}" data-name="${esc(m.name)}">내보내기</button>` : ''}</div>`).join('') || '멤버가 없어요';
      box.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => reportSheet(t, b.dataset.rep, b.dataset.name));
      box.querySelectorAll('[data-block]').forEach(b => b.onclick = () => { if (!confirm(b.dataset.name + '님을 차단할까요?\n이 사람이 쓴 일정·준비물·지출 제목이 내 화면에서 숨겨져요. 언제든 해제할 수 있어요.')) return; setBlocked([...new Set([...blockedIds(), b.dataset.block])]); toast('차단했어요'); render(); load(); });
      box.querySelectorAll('[data-unblock]').forEach(b => b.onclick = () => { setBlocked(blockedIds().filter(x => x !== b.dataset.unblock)); toast('차단을 해제했어요'); render(); load(); });
      box.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => {
        const old = b.dataset.name, who = b.dataset.ren;
        sheet(`<h2>이름 바꾸기</h2><label>새 이름</label><input name="nm" required maxlength="20" value="${esc(old)}">${actions()}`, d => {
          (async () => {
            try {
              const nn = d.nm.trim(); await rpc('tv_rename_member', {p_trip: t.id, p_user: who, p_name: nn});
              renameInTrip(t, old, nn); if (who === myId()) localStorage.setItem('travel-me', nn);
              save(); toast('이름을 바꿨어요');
            } catch (er) { toast(errMsg(er)); }
            membersSheet(t);
          })();
          return true;
        });
      });
      box.querySelectorAll('[data-kick]').forEach(b => b.onclick = async () => {
        if (!confirm(b.dataset.name + '님을 내보낼까요? 다시 참여할 수 없게 됩니다.')) return;
        try {
          await rpc('tv_kick_member', {p_trip: t.id, p_user: b.dataset.kick});
          t.members = (t.members || '').split(',').map(x => x.trim()).filter(x => x && x !== b.dataset.name).join(', ');
          save(); toast('내보냈어요'); load();
        } catch (e) { toast(errMsg(e)); }
      });
    } catch (e) { const box = $('#mlist'); if (box) box.textContent = errMsg(e); }
  };
  load(); loadReq();
}

function joinSheet(code = '') {
  if (!cloudOn) return settingsSheet();
  sheet(`<h2>🔑 초대코드로 참여</h2><label>초대코드</label><input name="code" required maxlength="6" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:4px;font-size:22px;text-align:center" value="${esc(code)}">
    <label>내 이름</label><input name="me" required maxlength="20" value="${esc(myName())}" placeholder="예: 민수">${actions().replace('저장', '참여')}`, d => {
    (async () => {
      try {
        const name = d.me.trim(); localStorage.setItem('travel-me', name);
        const res = await rpc('tv_join_trip', {p_code: d.code, p_name: name});
        const r = typeof res === 'string' ? {status: 'joined', trip_id: res} : res, id = r.trip_id;
        if (r.status === 'pending') {
          if (!pendingList().some(x => x.id === id)) setPending([...pendingList(), {id, code: d.code.toUpperCase().trim(), name}]);
          state = {trip: null, tab: 'plan', day: null}; render(); toast('참여 요청을 보냈어요. 방장이 수락하면 참여됩니다'); return;
        }
        const rows = await cloudGet(id); if (!rows?.length) throw new Error('x');
        let t = db.trips.find(x => x.id === id);
        if (!t) { t = fromRow(rows[0]); db.trips.push(t); }
        if (!(t.members || '').split(',').map(x => x.trim()).includes(name)) t.members = [t.members, name].filter(Boolean).join(', ');
        state = {trip: id, tab: 'plan', day: null}; save(); render(); toast('참여했어요!');
      } catch (e) { toast(errMsg(e)); }
    })();
    return true;
  });
}

function handleJoinLink() {
  const m = location.hash.match(/^#join=([A-Za-z0-9]{4,8})$/); if (!m) return;
  history.replaceState(null, '', location.pathname); joinSheet(m[1].toUpperCase());
}

const members = t => (t.members || '').split(',').map(x => x.trim()).filter(Boolean);
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
function settle(t) {
  const bal = {}; members(t).forEach(m => bal[m] = 0);
  (t.expenses || []).forEach(e => { const n = e.split.length || 1; bal[e.payer] = (bal[e.payer] || 0) + e.amount; e.split.forEach(m => bal[m] = (bal[m] || 0) - e.amount / n); });
  const cr = [], de = [];
  Object.entries(bal).forEach(([m, v]) => { v = Math.round(v); if (v > 0) cr.push([m, v]); else if (v < 0) de.push([m, -v]); });
  cr.sort((a, b) => b[1] - a[1]); de.sort((a, b) => b[1] - a[1]);
  const out = []; let i = 0, j = 0;
  while (i < cr.length && j < de.length) { const a = Math.min(cr[i][1], de[j][1]); out.push({from: de[j][0], to: cr[i][0], amt: a}); cr[i][1] -= a; de[j][1] -= a; if (!cr[i][1]) i++; if (!de[j][1]) j++; }
  return {bal, out};
}
function expenseView(t) {
  const ms = members(t), ex = t.expenses || [];
  if (!ms.length) return '<div class="card empty">정산하려면 먼저 여행 정보 수정(⋯ 메뉴)에서<br>함께하는 사람을 입력하세요.</div>';
  const total = ex.reduce((s, e) => s + e.amount, 0), {bal, out} = settle(t);
  return `<div class="card"><b>총 지출 ${won(total)}</b><div class="mut">1인 평균 ${won(total / ms.length)}</div></div>
    <div class="card"><b>정산 결과</b>${out.length ? out.map(o => `<div class="item"><div class="body"><b>${esc(o.from)} → ${esc(o.to)}</b></div><div class="time">${won(o.amt)}</div></div>`).join('') : '<div class="mut">정산할 금액이 없어요</div>'}
    <div class="mut" style="margin-top:8px">${Object.entries(bal).map(([m, v]) => `${esc(m)} ${v >= 0 ? '+' : ''}${Math.round(v).toLocaleString('ko-KR')}`).join(' · ')}</div></div>
    <div class="card"><b>지출 내역</b> <button type="button" class="btn ghost" id="bulk" style="float:right;padding:4px 10px;font-size:13px">📋 여러 건 붙여넣기</button>${ex.length ? ex.map(e => `<div class="item" data-exp="${e.id}"><div class="body"><b>${isBlocked(e.by) ? '(차단한 사용자의 지출)' : esc(e.title)}</b><div class="mut">${esc(e.payer)} 결제 · ${e.split.map(esc).join(', ')} 부담</div></div><div class="time">${won(e.amount)}</div></div>`).join('') : '<div class="empty">+ 버튼으로 지출을 추가하세요</div>'}</div>
    <button class="btn fab" id="add">+</button>`;
}
function editExpense(t, e) {
  const ms = members(t); if (!ms.length) return;
  sheet(`<h2>${e ? '지출 수정' : '지출 추가'}</h2>
    <label>항목</label><input name="title" required value="${esc(e?.title)}" placeholder="예: 점심 식사">
    <label>금액 (원)</label><input name="amount" type="number" min="1" inputmode="numeric" required value="${e?.amount || ''}">
    <label>결제한 사람</label><select name="payer">${ms.map(m => `<option ${e?.payer === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
    <label>함께 나눌 사람</label>${ms.map(m => `<div class="chk"><input type="checkbox" name="sp" value="${esc(m)}" ${!e || e.split.includes(m) ? 'checked' : ''}><span>${esc(m)}</span></div>`).join('')}
    ${actions(e ? '<button type="button" class="btn danger" id="del">삭제</button>' : '')}`, d => {
    const split = [...document.querySelectorAll('#sheet input[name=sp]:checked')].map(x => x.value);
    if (!split.length) { toast('나눌 사람을 선택하세요'); return false; }
    const n = {title: d.title, amount: Number(d.amount), payer: d.payer, split};
    t.expenses = t.expenses || [];
    if (e) Object.assign(e, n); else t.expenses.push({id: uid(), by: author(), ...n});
    save(); render();
  });
  $('#del')?.addEventListener('click', () => { t.expenses = t.expenses.filter(x => x !== e); save(); closeSheet(); render(); });
}

// 여행 데이터 안의 이름(멤버 목록, 지출의 결제자·부담자)을 함께 바꾼다
function renameInTrip(t, oldName, newName) {
  const norm = x => (x || '').replace(/\s+/g, '');
  const same = x => norm(x) === norm(oldName), swap = x => same(x) ? newName : x;
  t.members = [...new Set(members(t).map(swap))].join(', ');
  (t.expenses || []).forEach(e => { e.payer = swap(e.payer); e.split = [...new Set(e.split.map(swap))]; });
}

// 일정 문장 해석:  [날짜] [시간] 제목 | 장소 | 메모 | 담당
//   날짜: 12/6, 12.6, 12-6, 12월 6일, 2일차   시간: 09:00, 9시, 9시 30분, 오후 3시
//   날짜만 있는 줄은 그 아래 줄들의 날짜가 된다.
function parseSchedule(text, t, defDate) {
  const ds = days(t), items = [], pad = n => String(n).padStart(2, '0');
  const years = [...new Set([+t.start.slice(0, 4), +t.end.slice(0, 4)])];
  const toDate = (m, d) => { for (const y of years) { const x = `${y}-${pad(m)}-${pad(d)}`; if (ds.includes(x)) return x; } return null; };
  let cur = defDate && ds.includes(defDate) ? defDate : ds[0];
  for (const raw of text.split('\n')) {
    const line = raw.trim(); if (!line) continue;
    const parts = line.split(/\t|\|/).map(x => x.trim());
    let r = parts[0], m;
    if ((m = r.match(/^(\d{1,2})\s*일\s*차\s*/))) {
      const d = ds[+m[1] - 1]; if (!d) return {error: m[1] + '일차는 여행 기간 밖이에요'};
      cur = d; r = r.slice(m[0].length);
    } else if ((m = r.match(/^(\d{1,2})\s*[\/.\-월]\s*(\d{1,2})(?:\s*일(?![가-힣]))?\s*/))) {
      const d = toDate(+m[1], +m[2]); if (d) { cur = d; r = r.slice(m[0].length); }
    }
    r = r.replace(/^\(\s*[월화수목금토일]\s*(?:요일)?\s*\)\s*/, '');
    let time = '';
    if ((m = r.match(/^(오전|오후)?\s*(\d{1,2})\s*(?::(\d{2})|시(?!간)\s*(?:(\d{1,2})\s*분)?)\s*/))) {
      let h = +m[2]; const mi = +(m[3] ?? m[4] ?? 0);
      if (m[1] === '오후' && h < 12) h += 12; if (m[1] === '오전' && h === 12) h = 0;
      if (h <= 23 && mi <= 59) { time = pad(h) + ':' + pad(mi); r = r.slice(m[0].length); }
    }
    if (!r) { if (!time && parts.length === 1) continue; return {error: '제목이 없어요: ' + line.slice(0, 24)}; }
    items.push({id: uid(), by: author(), date: cur, time, title: r, place: parts[1] || '', who: parts[3] || '', remind: '', note: parts[2] || ''});
  }
  return {items};
}

function bulkSchedule(t) {
  sheet(`<h2>📋 여러 일정 붙여넣기</h2>
    <p class="mut">한 줄에 일정 하나씩 <b>[날짜] [시간] 제목 | 장소 | 메모</b> 순서로 적으세요. 장소와 메모는 생략해도 됩니다.</p>
    <p class="mut">날짜는 <b>12/6</b>, <b>12월 6일</b>, <b>2일차</b> 모두 됩니다. 날짜를 생략하면 지금 보고 있는 날(${fmt(state.day)})에 들어가고, 날짜만 적은 줄은 그 아래 줄들의 날짜가 됩니다. 시간은 <b>09:00</b>, <b>9시 30분</b>, <b>오후 3시</b> 형식입니다.</p>
    <textarea name="txt" rows="9" required placeholder="12/6&#10;09:00 호이아나 출발 | 호이아나 리조트 | 그랩&#10;10:00 카지노&#10;2일차 오후 1시 점심 | Hội An Wonder Restaurant"></textarea>${actions().replace('저장', '추가')}`, d => {
    const r = parseSchedule(d.txt, t, state.day);
    if (r.error) { toast(r.error); return false; }
    if (!r.items.length) { toast('추가할 일정이 없어요'); return false; }
    t.items.push(...r.items); state.day = r.items[0].date; save(); render(); toast(r.items.length + '건을 추가했어요');
  });
}

function reportSheet(t, userId, name) {
  sheet(`<h2>🚩 신고하기</h2><p class="mut">${userId ? esc(name) + '님을' : '이 여행을'} 신고합니다. 확인 후 조치하며, 신고한 사람은 상대에게 알려지지 않습니다.</p>
    <label>사유</label><select name="reason"><option>욕설·괴롭힘</option><option>음란·부적절한 내용</option><option>개인정보 노출</option><option>스팸·광고</option><option>기타</option></select>
    <label>자세한 내용 (선택)</label><textarea name="detail" rows="3" maxlength="500"></textarea>${actions().replace('저장', '신고')}`, d => {
    (async () => {
      try { await rpc('tv_report', {p_trip: t.id, p_user: userId, p_name: name, p_reason: d.reason, p_detail: d.detail || ''}); toast('신고했어요. 확인 후 조치할게요'); }
      catch (e) { toast(errMsg(e)); }
    })();
    return true;
  });
}

function deleteAllSheet() {
  sheet(`<h2>🗑 내 데이터 모두 삭제</h2><p>아래 내용이 <b>영구 삭제</b>되며 되돌릴 수 없어요.</p>
    <ul><li>이 기기의 모든 여행과 설정</li><li>내가 방장인 공유 여행 (다른 멤버에게서도 사라져요)</li><li>서버에 저장된 내 참여 정보</li></ul>
    <p class="mut">계속하려면 아래에 <b>삭제</b>라고 입력하세요.</p><input name="c" autocomplete="off">${actions().replace('저장', '영구 삭제')}`, d => {
    if (d.c.trim() !== '삭제') { toast('"삭제"를 입력하세요'); return false; }
    (async () => {
      try { if (cloudOn && session) await rpc('tv_delete_my_data', {}); }
      catch (e) { toast('서버 삭제에 실패했어요. 인터넷을 확인하고 다시 시도하세요'); return; }
      db.trips = []; session = null;
      ['travel-planner-v1', 'travel-session', 'travel-me', 'travel-pending', 'travel-fired'].forEach(k => localStorage.removeItem(k));
      try { const ln = LN(); if (ln) { const p = await ln.getPending(); if (p.notifications.length) await ln.cancel({notifications: p.notifications.map(n => ({id: n.id}))}); } } catch {}
      location.reload();
    })();
    return true;
  });
}

function bulkExpenses(t) {
  sheet(`<h2>📋 지출 여러 건 붙여넣기</h2>
    <p class="mut">한 줄에 한 건씩 <b>항목 | 금액 | 결제한 사람 | 나눌 사람</b> 순서로 적으세요. 나눌 사람을 생략하면 전원이 나눕니다. 여러 명은 / 로 구분합니다. 엑셀에서 복사한 표(탭 구분)도 됩니다. 목록에 없는 이름은 멤버로 자동 추가돼요.</p>
    <textarea name="txt" rows="8" required placeholder="호텔 | 1040136 | 민수"></textarea>${actions().replace('저장', '추가')}`, d => {
    const norm = x => x.replace(/\s+/g, '');
    const ms = members(t), added = [];
    const resolve = n => { const f = [...ms, ...added].find(m => norm(m) === norm(n)); if (f) return f; added.push(n.trim()); return n.trim(); };
    const rows = [];
    for (const line of d.txt.split('\n').map(l => l.trim()).filter(Boolean)) {
      const c = line.split(/\t|\|/).map(x => x.trim());
      const amount = Number((c[1] || '').replace(/[^\d]/g, ''));
      if (!c[0] || !amount || !c[2]) { toast('형식을 확인하세요: ' + line.slice(0, 20)); return false; }
      rows.push({title: c[0], amount, payer: resolve(c[2]), split: c[3] ? c[3].split('/').map(x => x.trim()).filter(Boolean).map(resolve) : null});
    }
    const all = [...ms, ...added];
    t.expenses = t.expenses || [];
    rows.forEach(r => t.expenses.push({id: uid(), by: author(), title: r.title, amount: r.amount, payer: r.payer, split: r.split || all}));
    if (added.length) t.members = all.join(', ');
    save(); render(); toast(rows.length + '건을 추가했어요' + (added.length ? ' · 멤버 추가: ' + added.join(', ') : ''));
  });
}

function showMap(place) {
  const q = encodeURIComponent(place);
  sheet(`<h2>🗺️ ${esc(place)}</h2>
    <iframe title="지도" style="width:100%;height:60vh;border:0;border-radius:10px" loading="lazy" src="https://maps.google.com/maps?q=${q}&z=15&output=embed"></iframe>
    <div class="actions"><a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${q}" style="text-decoration:none">지도 앱에서 열기</a><button type="button" class="btn ghost" data-cancel>닫기</button></div>`, () => {});
}

// ---------- 네이티브 앱(Capacitor)에서는 앱을 닫아도 오는 로컬 알림을 예약한다 ----------
const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const LN = () => isNative ? window.Capacitor.Plugins?.LocalNotifications : null;
const buzz = kind => { const h = isNative && window.Capacitor.Plugins?.Haptics; if (!h) return; try { kind === 'ok' ? h.notification({type: 'SUCCESS'}) : h.impact({style: 'LIGHT'}); } catch {} };
const nid = str => { let h = 7; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2000000000 + 1; };
async function syncNativeReminders() {
  const ln = LN(); if (!ln) return;
  try {
    let perm = await ln.checkPermissions();
    if (perm.display !== 'granted') { const hasAny = db.trips.some(t => (t.items || []).some(i => i.remind !== '' && i.remind != null)); if (!hasAny) return; perm = await ln.requestPermissions(); if (perm.display !== 'granted') return; }
    const pend = await ln.getPending();
    if (pend.notifications.length) await ln.cancel({notifications: pend.notifications.map(n => ({id: n.id}))});
    const now = Date.now(), list = [];
    for (const t of db.trips) for (const i of t.items || []) {
      if (i.remind === '' || i.remind == null || !i.time) continue;
      const at = new Date(i.date + 'T' + i.time).getTime() - Number(i.remind) * 60000;
      if (at > now) list.push({at, n: {id: nid(i.id), title: t.name, body: (Number(i.remind) ? i.remind + '분 전' : '지금') + ' · ' + i.title + (i.place ? ' (' + i.place + ')' : ''), schedule: {at: new Date(at), allowWhileIdle: true}}});
    }
    list.sort((a, b) => a.at - b.at);              // iOS는 예약 64개까지: 가까운 것부터
    if (list.length) await ln.schedule({notifications: list.slice(0, 60).map(x => x.n)});
  } catch (e) { /* 알림 실패는 앱 동작에 영향 없음 */ }
}

// 일정 알림: 앱이 열려 있는 동안 30초마다 확인 (서버 푸시 아님)
async function askNotify() {
  if (isNative) { const ln = LN(); if (!ln) return false; const p = await ln.requestPermissions(); if (p.display !== 'granted') toast('알림이 꺼져 있어요. 설정에서 알림을 허용해주세요'); else syncNativeReminders(); return p.display === 'granted'; }
  if (!('Notification' in window)) { toast('이 브라우저는 알림을 지원하지 않아요'); return false; }
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') toast('알림이 차단되어 있어요. 브라우저 설정에서 허용해주세요');
  return Notification.permission === 'granted';
}
const fired = new Set(JSON.parse(localStorage.getItem('travel-fired') || '[]'));
async function checkReminders() {
  if (isNative) return;
  const now = Date.now();
  for (const t of db.trips) for (const i of t.items || []) {
    if (i.remind === '' || i.remind == null || !i.time || fired.has(i.id)) continue;
    const at = new Date(i.date + 'T' + i.time).getTime();
    if (now >= at - Number(i.remind) * 60000 && now <= at + 30 * 60000) {
      fired.add(i.id); localStorage.setItem('travel-fired', JSON.stringify([...fired].slice(-300)));
      const msg = (Number(i.remind) ? i.remind + '분 전' : '지금') + ' · ' + i.title + (i.place ? ' (' + i.place + ')' : '');
      toast('🔔 ' + msg);
      if ('Notification' in window && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker?.ready;
        reg ? reg.showNotification(t.name, {body: msg, icon: 'icons/icon-192.png'}) : new Notification(t.name, {body: msg});
      }
    }
  }
}
setInterval(checkReminders, 30000); setTimeout(checkReminders, 1500);

$('#back').onclick = () => { state.trip = null; render(); };
$('#menu').onclick = menu;
render(); handleJoinLink();
const doSync = async () => { const ch = await syncAll(); if (ch) syncNativeReminders(); if (ch && $('#sheet').hidden && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) render(); };
setInterval(doSync, 12000); setTimeout(doSync, 800); setTimeout(() => syncNativeReminders(), 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) doSync(); });
if ('serviceWorker' in navigator && !isNative) navigator.serviceWorker.register('sw.js').catch(() => {});
