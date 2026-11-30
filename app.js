'use strict';
const KEY = 'travel-planner-v1';
let db = JSON.parse(localStorage.getItem(KEY) || '{"trips":[]}');
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = d => new Date(d + 'T00:00:00').toLocaleDateString('ko-KR', {month:'long', day:'numeric', weekday:'short'});
const days = t => { const out = [], e = new Date(t.end + 'T00:00:00'); for (let d = new Date(t.start + 'T00:00:00'); d <= e && out.length < 60; d.setDate(d.getDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; setTimeout(() => t.hidden = true, 2200); };
let state = {trip: null, tab: 'plan', day: null};

function sheet(html, onsubmit) {
  const s = $('#sheet'); s.innerHTML = `<form class="panel">${html}</form>`; s.hidden = false;
  const f = s.firstChild;
  f.onsubmit = e => { e.preventDefault(); const r = onsubmit(Object.fromEntries(new FormData(f))); if (r !== false) closeSheet(); };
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
  v.innerHTML = (trips.length ? trips.map(t => `<div class="card trip" data-id="${t.id}"><h3>${esc(t.name)}</h3>
    <div class="mut">📍 ${esc(t.dest || '목적지 미정')} · ${fmt(t.start)} ~ ${fmt(t.end)}</div>
    <div class="mut">👥 ${esc(t.members || '혼자')}</div></div>`).join('')
    : '<div class="empty">아직 여행이 없어요.<br>+ 버튼으로 첫 여행을 만들어보세요!</div>')
    + '<button class="btn fab" id="add" aria-label="새 여행">+</button>';
  v.querySelectorAll('.trip').forEach(el => el.onclick = () => { state = {trip: el.dataset.id, tab: 'plan', day: null}; render(); });
  $('#add').onclick = () => editTrip();
}

function editTrip(t) {
  const today = new Date().toISOString().slice(0, 10);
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
  $('#del')?.addEventListener('click', () => { if (confirm('이 여행을 삭제할까요?')) { db.trips = db.trips.filter(x => x !== t); state.trip = null; save(); closeSheet(); render(); } });
}

function renderTrip(t) {
  const ds = days(t); if (!state.day || !ds.includes(state.day)) state.day = ds[0];
  const v = $('#view');
  const tab = (k, l) => `<button class="${state.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`;
  let body = '';
  if (state.tab === 'plan') {
    const items = t.items.filter(i => i.date === state.day).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    body = `<div class="tabs">${ds.map((d, i) => `<button class="${d === state.day ? 'on' : ''}" data-day="${d}">${i + 1}일차 · ${fmt(d)}</button>`).join('')}</div>
      <div class="card">${items.length ? items.map(i => `<div class="item" data-item="${i.id}"><div class="time">${esc(i.time) || '--:--'}</div>
      <div class="body"><b>${esc(i.title)}</b>${i.place ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.place)}">📍 ${esc(i.place)}</a>` : ''}
      ${i.note ? `<div class="mut">${esc(i.note)}</div>` : ''}${i.who ? `<span class="who">👤 ${esc(i.who)}</span>` : ''}</div></div>`).join('')
      : '<div class="empty">이 날의 일정이 없어요</div>'}</div><button class="btn fab" id="add">+</button>`;
  } else {
    body = `<div class="card"><form id="tf" class="row"><input name="t" placeholder="준비물 추가 (예: 여권)" required><button class="btn" style="flex:none">추가</button></form>
      ${t.todos.map(x => `<div class="chk ${x.done ? 'done' : ''}"><input type="checkbox" data-todo="${x.id}" ${x.done ? 'checked' : ''}><span>${esc(x.text)}</span><button class="x" data-rm="${x.id}">×</button></div>`).join('')}</div>`;
  }
  v.innerHTML = `<div class="card"><div class="mut">📍 ${esc(t.dest || '목적지 미정')} · ${fmt(t.start)} ~ ${fmt(t.end)}<br>👥 ${esc(t.members || '혼자')}</div></div>
    <div class="tabs">${tab('plan', '📅 일정')}${tab('todo', '🎒 준비물')}</div>${body}`;
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; render(); });
  v.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { state.day = b.dataset.day; render(); });
  v.querySelectorAll('[data-item]').forEach(b => b.onclick = () => editItem(t, t.items.find(i => i.id === b.dataset.item)));
  $('#add')?.addEventListener('click', () => editItem(t));
  $('#tf')?.addEventListener('submit', e => { e.preventDefault(); t.todos.push({id: uid(), text: new FormData(e.target).get('t'), done: false}); save(); render(); });
  v.querySelectorAll('[data-todo]').forEach(c => c.onchange = () => { const x = t.todos.find(y => y.id === c.dataset.todo); x.done = c.checked; save(); render(); });
  v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { t.todos = t.todos.filter(y => y.id !== b.dataset.rm); save(); render(); });
}

function editItem(t, i) {
  sheet(`<h2>${i ? '일정 수정' : '일정 추가'}</h2>
    <div class="row"><div><label>날짜</label><select name="date">${days(t).map(d => `<option value="${d}" ${(i?.date || state.day) === d ? 'selected' : ''}>${fmt(d)}</option>`).join('')}</select></div>
    <div><label>시간</label><input type="time" name="time" value="${i?.time || ''}"></div></div>
    <label>할 일</label><input name="title" required value="${esc(i?.title)}" placeholder="예: 성산일출봉 등반">
    <label>장소 (지도 링크 자동 생성)</label><input name="place" value="${esc(i?.place)}">
    <label>담당/참여자</label><input name="who" value="${esc(i?.who)}" placeholder="예: 민수">
    <label>메모</label><textarea name="note" rows="2">${esc(i?.note)}</textarea>
    ${actions(i ? '<button type="button" class="btn danger" id="del">삭제</button>' : '')}`, d => {
    if (i) Object.assign(i, d); else t.items.push({id: uid(), ...d});
    state.day = d.date; save(); render();
  });
  $('#del')?.addEventListener('click', () => { t.items = t.items.filter(x => x !== i); save(); closeSheet(); render(); });
}

// 공유: 여행 데이터를 링크(#share=...)로 인코딩
const enc = o => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = s => JSON.parse(decodeURIComponent(escape(atob(s))));
function menu() {
  const t = db.trips.find(x => x.id === state.trip);
  sheet(`<h2>메뉴</h2>
    ${t ? '<p><button type="button" class="btn" id="share">🔗 이 여행 공유 링크 복사</button></p><p><button type="button" class="btn ghost" id="edit">✏️ 여행 정보 수정</button></p>' : ''}
    <p><button type="button" class="btn ghost" id="exp">⬇️ 전체 백업(JSON)</button></p>
    <p><button type="button" class="btn ghost" id="imp">⬆️ 백업 불러오기</button></p>
    <div class="actions"><button type="button" class="btn ghost" data-cancel>닫기</button></div>`, () => {});
  $('#share')?.addEventListener('click', async () => {
    const url = location.origin + location.pathname + '#share=' + enc(t);
    try { if (navigator.share) await navigator.share({title: t.name, url}); else { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); } } catch {}
    closeSheet();
  });
  $('#edit')?.addEventListener('click', () => { closeSheet(); editTrip(t); });
  $('#exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], {type: 'application/json'})); a.download = 'travel-backup.json'; a.click(); closeSheet(); };
  $('#imp').onclick = () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.json'; f.onchange = async () => { try { const n = JSON.parse(await f.files[0].text()); if (!Array.isArray(n.trips)) throw 0; n.trips.forEach(x => { if (!db.trips.some(y => y.id === x.id)) db.trips.push(x); }); save(); closeSheet(); render(); toast('불러왔어요'); } catch { toast('올바른 백업 파일이 아니에요'); } }; f.click(); };
}

function importShared() {
  const m = location.hash.match(/^#share=(.+)$/); if (!m) return;
  history.replaceState(null, '', location.pathname);
  try {
    const t = dec(m[1]); if (!t.id || !t.start || !t.end) throw 0;
    sheet(`<h2>공유된 여행</h2><p><b>${esc(t.name)}</b><br><span class="mut">${esc(t.dest)} · ${t.start} ~ ${t.end}</span></p>
      <p class="mut">내 기기에 사본으로 저장합니다. (이후 수정은 서로 자동 반영되지 않아요)</p>
      <div class="actions"><button type="button" class="btn ghost" data-cancel>취소</button><button class="btn">내 여행에 추가</button></div>`, () => {
      t.id = uid(); t.items = (t.items || []).map(i => ({...i, id: uid()})); t.todos = (t.todos || []).map(i => ({...i, id: uid()}));
      db.trips.push(t); state = {trip: t.id, tab: 'plan', day: null}; save(); render();
    });
  } catch { toast('공유 링크가 올바르지 않아요'); }
}

$('#back').onclick = () => { state.trip = null; render(); };
$('#menu').onclick = menu;
render(); importShared();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
