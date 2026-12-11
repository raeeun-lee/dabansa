// 다반사 베이커리 — 재료·레시피·스타터 관리 (GitHub 저장소를 데이터 저장소로 사용)

const LS_CFG = 'dabansa.cfg';
const LS_DB = 'dabansa.db';
const DB_PATH = 'data/db.json';
const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || location.protocol === 'file:';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');
const dlg = $('#dlg');

// ---------- 공통 도구 ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const fmt = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('ko-KR');
const won = (n) => Math.round(n).toLocaleString('ko-KR') + '원';
const p2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const stamp = (d = new Date()) => `${d.getFullYear()}. ${p2(d.getMonth() + 1)}. ${p2(d.getDate())}. ${p2(d.getHours())}:${p2(d.getMinutes())}`;
const parseStamp = (s) => { const m = /(\d{4})\. (\d{2})\. (\d{2})\. (\d{2}):(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null; };
const uid = () => Math.random().toString(36).slice(2, 8);
const clone = (o) => JSON.parse(JSON.stringify(o));
const KIND = { flour: '밀가루', water: '물', other: '기타' };

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

// ---------- 설정과 저장소 ----------
function defaultCfg() {
  const m = /^(.+)\.github\.io$/.exec(location.hostname);
  const seg = location.pathname.split('/').filter(Boolean)[0];
  return { owner: m ? m[1] : 'raeeun-lee', repo: m && seg ? seg : 'dabansa', branch: 'main', token: '' };
}
let cfg = { ...defaultCfg(), ...JSON.parse(localStorage.getItem(LS_CFG) || '{}') };
const mode = () => (cfg.token ? 'github' : isLocalHost ? 'local' : 'viewer');
const canEdit = () => mode() !== 'viewer';

function emptyDb() {
  return {
    version: 1,
    ingredients: [
      { id: 'white', name: '백밀(강력분)', kind: 'flour', stock: 0, unitCost: 0, low: 0 },
      { id: 'wholewheat', name: '통밀가루', kind: 'flour', stock: 0, unitCost: 0, low: 0 },
      { id: 'water', name: '물', kind: 'water', stock: 0, unitCost: 0, low: 0 },
      { id: 'salt', name: '소금', kind: 'other', stock: 0, unitCost: 0, low: 0 },
    ],
    recipes: [],
    starter: {
      mode: 'base', total: 100, seed: 6.5,
      base: { seed: 6.5, water: 43.5 },
      flours: [{ ingredientId: 'wholewheat', ratio: 6.5 }, { ingredientId: 'white', ratio: 43.5 }],
      log: [],
    },
    stockLog: [],
  };
}
let db = emptyDb();
let dbSha = null;

async function gh(path, opt = {}) {
  return fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/${path}`, {
    ...opt,
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opt.headers || {}) },
  });
}

function normalize(d) {
  const e = emptyDb();
  const out = { ...e, ...d };
  out.starter = { ...e.starter, ...(d.starter || {}) };
  out.starter.base = { ...e.starter.base, ...(out.starter.base || {}) };
  return out;
}

async function loadDb() {
  dbSha = null;
  if (mode() === 'github') {
    const r = await gh(`contents/${DB_PATH}?ref=${encodeURIComponent(cfg.branch)}`);
    if (r.status === 404) { db = emptyDb(); return; }
    if (r.status === 401 || r.status === 403) throw new Error('토큰이 올바르지 않거나 권한이 없습니다. 설정을 확인하세요.');
    if (!r.ok) throw new Error(`GitHub 에서 데이터를 읽지 못했습니다 (${r.status}).`);
    const j = await r.json();
    dbSha = j.sha;
    db = normalize(JSON.parse(b64decode(j.content)));
    return;
  }
  if (mode() === 'local') {
    const s = localStorage.getItem(LS_DB);
    if (s) { db = normalize(JSON.parse(s)); return; }
  }
  try {
    const r = await fetch(`${DB_PATH}?t=${Date.now()}`);
    db = r.ok ? normalize(await r.json()) : emptyDb();
  } catch { db = emptyDb(); }
}

async function writeDb(message) {
  if (db.stockLog.length > 1000) db.stockLog = db.stockLog.slice(-1000);
  if (mode() === 'local') { localStorage.setItem(LS_DB, JSON.stringify(db)); return; }
  if (mode() !== 'github') throw new Error('읽기 전용입니다.');
  const body = { message, content: b64encode(JSON.stringify(db, null, 1)), branch: cfg.branch };
  if (dbSha) body.sha = dbSha;
  const r = await gh(`contents/${DB_PATH}`, { method: 'PUT', body: JSON.stringify(body) });
  if (r.status === 409 || r.status === 422) throw new Error('다른 곳에서 먼저 저장했습니다. 새로고침한 뒤 다시 시도하세요.');
  if (!r.ok) throw new Error(`GitHub 저장에 실패했습니다 (${r.status}).`);
  dbSha = (await r.json()).content.sha;
}
let saveChain = Promise.resolve();
async function commit(message, okMsg = '저장했습니다') {
  const p = saveChain.then(() => writeDb(message));
  saveChain = p.catch(() => {});
  try { await p; toast(okMsg); return true; } catch (e) { toast(e.message); return false; }
}

// ---------- 사진 ----------
function resizeImage(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 읽지 못했습니다.')); };
    img.src = url;
  });
}
const sessionPhotos = {};
async function storePhoto(file) {
  if (mode() === 'local') return resizeImage(file, 800);
  const dataUrl = await resizeImage(file, 1280);
  const path = `photos/${today()}-${uid()}.jpg`;
  const r = await gh(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: `사진 추가: ${path}`, content: dataUrl.split(',')[1], branch: cfg.branch }) });
  if (!r.ok) throw new Error(`사진을 올리지 못했습니다 (${r.status}).`);
  sessionPhotos[path] = dataUrl;
  return path;
}
function photoSrc(p) {
  if (p.startsWith('data:')) return p;
  if (sessionPhotos[p]) return sessionPhotos[p];
  if (isLocalHost) return p;
  return `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${p}`;
}

// ---------- 계산 ----------
const ing = (id) => db.ingredients.find((i) => i.id === id);

function addStock(ingredientId, delta, reason) {
  const i = ing(ingredientId);
  if (!i || !delta) return;
  i.stock = Math.round((num(i.stock) + delta) * 10) / 10;
  db.stockLog.push({ at: stamp(), ingredientId, delta: Math.round(delta * 10) / 10, reason });
}

function starterPlan(s = db.starter) {
  const fl = s.flours.filter((f) => ing(f.ingredientId));
  const rs = fl.reduce((a, f) => a + num(f.ratio), 0);
  const T = num(s.total);
  let seed, flour, water;
  if (s.mode === 'base') {
    const parts = num(s.base.seed) + num(s.base.water) + rs;
    if (parts <= 0 || T <= 0) return null;
    seed = (T * num(s.base.seed)) / parts;
    water = (T * num(s.base.water)) / parts;
    flour = (T * rs) / parts;
  } else {
    seed = num(s.seed);
    if (T <= 0 || seed <= 0 || seed >= T) return null;
    flour = water = (T - seed) / 2;
  }
  const flours = fl.map((f) => ({ ingredientId: f.ingredientId, name: ing(f.ingredientId).name, g: rs > 0 ? (flour * num(f.ratio)) / rs : 0 }));
  const cost = flours.reduce((a, f) => a + f.g * num(ing(f.ingredientId).unitCost), 0);
  return { total: T, seed, flour, water, flours, cost };
}

// 레시피 계산에 쓰는 스타터 구성: 마지막 리프레시 기록, 없으면 현재 배합 설정
function starterComp() {
  const L = db.starter.log[0] || starterPlan();
  if (!L || L.flour + L.water <= 0) return { ff: 0.5, unitCost: 0 };
  return { ff: L.flour / (L.flour + L.water), unitCost: num(L.cost) / (L.flour + L.water) };
}

function calcRecipe(r) {
  const sc = starterComp();
  let flour = 0, water = 0, total = 0, cost = 0;
  for (const it of r.items) {
    const q = num(it.qty), i = ing(it.ingredientId);
    total += q;
    if (!i) continue;
    if (i.kind === 'flour') flour += q;
    if (i.kind === 'water') water += q;
    cost += q * num(i.unitCost);
  }
  const s = num(r.starterQty);
  total += s;
  cost += s * sc.unitCost;
  const F = flour + s * sc.ff, W = water + s * (1 - sc.ff);
  return { flour, F, W, total, cost, hyd: F > 0 ? (W / F) * 100 : null, sc };
}
const bp = (q, flour) => (flour > 0 && num(q) > 0 ? fmt((num(q) / flour) * 100) + '%' : '-');

// ---------- 대화상자 ----------
function dialog(title, body, onOk, okLabel = '저장') {
  dlg.innerHTML = `<form><h3>${esc(title)}</h3>${body}<p class="err"></p>
    <div class="acts"><button type="button" data-close>${onOk ? '취소' : '닫기'}</button>${onOk ? `<button class="go" type="submit">${esc(okLabel)}</button>` : ''}</div></form>`;
  const form = $('form', dlg);
  $('[data-close]', dlg).onclick = () => dlg.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = await onOk(Object.fromEntries(new FormData(form)), form);
    if (err) { $('.err', dlg).textContent = err; return; }
    dlg.close();
  };
  form.oninput = () => { $('.err', dlg).textContent = ''; };
  dlg.showModal();
  return form;
}

// ---------- 머리말 ----------
function renderChrome(active) {
  const items = canEdit()
    ? [['recipes', '#/', '레시피', 'img/cat-recipe.png'], ['ingredients', '#/ingredients', '재료', 'img/cat-ingredient.png'], ['starter', '#/starter', '스타터', 'img/cat-starter.png']]
    : [['recipes', '#/', '레시피', 'img/cat-recipe.png']];
  $('#nav').innerHTML = items.map(([k, href, label, img]) => `<a href="${href}" class="${k === active ? 'on' : ''}"><img src="${img}" alt="">${label}</a>`).join('')
    + `<a href="#/settings" class="gear ${active === 'settings' ? 'on' : ''}">설정</a>`;
  const b = $('#banner');
  if (loadError) b.innerHTML = `<p class="note warn">${esc(loadError)}</p>`;
  else if (mode() === 'local') b.innerHTML = '<p class="note">연습 모드입니다. 지금은 이 브라우저에만 저장됩니다. GitHub 에 저장하려면 설정에서 토큰을 입력하세요.</p>';
  else b.innerHTML = '';
}

// ---------- 레시피 목록 ----------
const flt = { q: '', type: '', tags: new Set() };
const visibleRecipes = () => db.recipes.filter((r) => canEdit() || r.public).sort((a, b) => (b.date + (b.updatedAt || '')).localeCompare(a.date + (a.updatedAt || '')));

function viewList() {
  renderChrome('recipes');
  const all = visibleRecipes();
  const types = [...new Set(all.map((r) => r.breadType).filter(Boolean))];
  const tags = [...new Set(all.flatMap((r) => r.tags || []))];
  view.innerHTML = `
    <div class="card">
      <div class="row-head"><h2>레시피</h2><span class="grow"></span>${canEdit() ? '<a class="btn go" href="#/r/new">새 레시피</a>' : ''}</div>
      <div class="grid" style="grid-template-columns:minmax(0,1fr) 150px">
        <input id="q" placeholder="제목이나 태그 검색" value="${esc(flt.q)}" aria-label="검색">
        <select id="ty" aria-label="빵 종류"><option value="">모든 빵 종류</option>${types.map((t) => `<option ${t === flt.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      </div>
      <div class="tags" id="tagbar" style="margin-top:10px">${tags.map((t) => `<button class="tag ${flt.tags.has(t) ? '' : 'off'}" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>
    </div>
    <div id="cards"></div>`;
  const draw = () => {
    const q = flt.q.trim().toLowerCase();
    const list = all.filter((r) => (!flt.type || r.breadType === flt.type)
      && [...flt.tags].every((t) => (r.tags || []).includes(t))
      && (!q || r.title.toLowerCase().includes(q) || (r.tags || []).some((t) => t.toLowerCase().includes(q))));
    $('#cards').innerHTML = list.length ? `<div class="cards">${list.map(cardHtml).join('')}</div>`
      : `<div class="empty"><img src="img/cat-recipe.png" alt=""><p>${all.length ? '조건에 맞는 레시피가 없습니다.' : canEdit() ? '첫 레시피를 적어 보세요.' : '공개된 레시피가 아직 없습니다.'}</p></div>`;
  };
  draw();
  $('#q').oninput = (e) => { flt.q = e.target.value; draw(); };
  $('#ty').onchange = (e) => { flt.type = e.target.value; draw(); };
  $('#tagbar').onclick = (e) => {
    const t = e.target.dataset.tag;
    if (!t) return;
    flt.tags.has(t) ? flt.tags.delete(t) : flt.tags.add(t);
    e.target.classList.toggle('off');
    draw();
  };
}
function cardHtml(r) {
  const c = calcRecipe(r);
  const cost = r.baked ? r.baked.cost : c.cost;
  const pic = r.photos?.[0] ? `<img src="${esc(photoSrc(r.photos[0]))}" alt="" loading="lazy">` : '<img class="ph" src="img/cat-bread.png" alt="">';
  return `<a class="rc" href="#/${canEdit() ? 'r' : 'p'}/${esc(r.id)}">
    <div class="pic">${pic}</div>
    <p class="t">${esc(r.title)}</p>
    <p class="sub" style="margin:0">${esc(r.date)}${canEdit() ? ` · 원가 ${won(cost)}` : ''}${c.hyd != null ? ` · 수분율 ${fmt(c.hyd)}%` : ''}</p>
    <div class="tags" style="margin-top:6px">${(r.tags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}
      ${r.baked ? '<span class="badge">구움</span>' : ''}${r.public && canEdit() ? '<span class="badge">공개</span>' : ''}</div>
  </a>`;
}

// ---------- 레시피 작성 ----------
let draft = null;
const newRecipe = () => ({ id: null, title: '', date: today(), breadType: '', tags: [], items: [{ ingredientId: '', qty: '' }], starterQty: '', steps: [{ text: '', at: '' }], photos: [], review: '', public: false, baked: null });

function viewEditor(id) {
  renderChrome('recipes');
  if (id === 'new') draft = newRecipe();
  else {
    const r = db.recipes.find((x) => x.id === id);
    if (!r) { view.innerHTML = '<div class="empty"><img src="img/cat-recipe.png" alt=""><p>레시피를 찾을 수 없습니다.</p><a class="btn" href="#/">목록으로</a></div>'; return; }
    draft = { ...newRecipe(), ...clone(r) };
  }
  drawEditor();
}

const ingOptions = (sel) => '<option value="">재료 선택</option>' + db.ingredients.map((i) => `<option value="${esc(i.id)}" ${i.id === sel ? 'selected' : ''}>${esc(i.name)}</option>`).join('');

function drawEditor() {
  const d = draft;
  const others = db.recipes.filter((r) => r.id !== d.id).sort((a, b) => b.date.localeCompare(a.date));
  const types = [...new Set(db.recipes.map((r) => r.breadType).filter(Boolean))];
  const autoTitle = `${d.date} ${d.breadType || '빵'}`;
  view.innerHTML = `
  <div class="card">
    <div class="row-head"><h2>${d.id ? '레시피 수정' : '새 레시피'}</h2><span class="grow"></span>
      ${d.baked ? `<span class="badge">구움 ${esc(d.baked.at)}</span>` : ''}
      ${d.id ? `<a class="btn mini" href="#/p/${esc(d.id)}">글로 보기</a>` : ''}</div>
    <div class="grid g3">
      <label class="f"><span>제목</span><input data-f="title" value="${esc(d.title)}" placeholder="${esc(autoTitle)}"></label>
      <label class="f"><span>날짜</span><input type="date" data-f="date" value="${esc(d.date)}"></label>
      <label class="f"><span>빵 종류</span><input data-f="breadType" value="${esc(d.breadType)}" list="types" placeholder="캄파뉴"><datalist id="types">${types.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></label>
    </div>
    <label class="f" style="margin-top:10px"><span>태그</span></label>
    <div class="tags" id="tagbox"></div>
    ${others.length ? `<div class="box" style="margin-top:14px">
      <div class="sub" style="margin-bottom:6px">이전 레시피에서 가져오기</div>
      <div class="row-head" style="margin:0">
        <select id="impSel" style="flex:1;min-width:170px" aria-label="가져올 레시피">${others.map((r) => `<option value="${esc(r.id)}">${esc(r.title)} (${esc(r.date)})</option>`).join('')}</select>
        <label class="chk"><input type="checkbox" id="impI" checked> 재료</label>
        <label class="chk"><input type="checkbox" id="impS" checked> 공정</label>
        <button data-act="import">가져오기</button>
      </div></div>` : ''}
  </div>

  <div class="card">
    <div class="row-head"><h3>재료</h3><span class="grow"></span><span class="sub">배수</span>
      <button class="mini" data-act="scale" data-m="0.5">½배</button><button class="mini" data-act="scale" data-m="2">2배</button>
      <input id="mx" type="number" step="0.1" min="0" placeholder="1.5" style="width:70px" aria-label="배수 직접 입력"><button class="mini" data-act="scale">적용</button></div>
    <div class="tbl">
      <div class="tr ti h"><span>재료</span><span>양(g)</span><span class="r">베이커스%</span><span class="r unit">g당 단가</span><span class="r">금액</span><span></span></div>
      ${d.items.map((it, n) => `<div class="tr ti" data-row="${n}">
        <select data-i="${n}" data-k="ingredientId" aria-label="재료">${ingOptions(it.ingredientId)}</select>
        <input type="number" step="any" min="0" data-i="${n}" data-k="qty" value="${esc(it.qty)}" aria-label="양">
        <span class="r c-bp"></span><span class="r sub unit c-unit"></span><span class="r c-amt"></span>
        <button class="x" data-act="delItem" data-n="${n}" aria-label="재료 삭제">×</button></div>`).join('')}
      <div class="tr ti" data-row="starter">
        <span>스타터<span class="kind" id="scKind"></span></span>
        <input type="number" step="any" min="0" data-f="starterQty" value="${esc(d.starterQty)}" aria-label="스타터 양">
        <span class="r c-bp"></span><span class="r sub unit c-unit"></span><span class="r c-amt"></span><span></span></div>
    </div>
    <button class="mini" data-act="addItem" style="margin-top:8px">재료 추가</button>
    <div class="mets">
      <div class="met">수분율 (스타터 포함)<b id="mHyd"></b><small id="mHydD"></small></div>
      <div class="met">총 밀가루 (스타터 포함)<b id="mF"></b></div>
      <div class="met">반죽 총량<b id="mT"></b></div>
      <div class="met">원가 합계<b id="mC"></b></div>
    </div>
  </div>

  <div class="card">
    <div class="row-head"><h3>공정</h3></div>
    <div class="tbl">
      ${d.steps.map((s, n) => `<div class="tr ts">
        <span class="sub">${n + 1}</span>
        <input data-s="${n}" data-k="text" value="${esc(s.text)}" placeholder="오토리즈 40분" aria-label="공정 내용">
        <input class="at" data-s="${n}" data-k="at" value="${esc(s.at)}" placeholder="yyyy. mm. dd. HH:MM" aria-label="일시">
        <button class="mini now" data-act="now" data-n="${n}">지금</button>
        <button class="x" data-act="delStep" data-n="${n}" aria-label="단계 삭제">×</button></div>`).join('')}
    </div>
    <button class="mini" data-act="addStep" style="margin-top:8px">단계 추가</button>
  </div>

  <div class="card">
    <div class="row-head"><h3>사진과 후기</h3></div>
    <div class="photos" id="photos"></div>
    <textarea data-f="review" placeholder="크럼이 촘촘했다. 다음엔 수분 5% 더." style="margin-top:10px" aria-label="후기">${esc(d.review)}</textarea>
    <div class="row-head" style="margin:12px 0 0">
      <label class="chk"><input type="checkbox" data-f="public" ${d.public ? 'checked' : ''}> 웹에 공개</label>
      ${d.id && d.public ? '<button class="mini blue" data-act="share">주소 복사</button>' : ''}
      <span class="grow"></span>
      ${d.id ? '<button class="danger" data-act="delete">삭제</button>' : ''}
      <button data-act="save">저장</button>
      ${d.baked ? '<button data-act="unbake">재고 차감 취소</button>' : '<button class="go" data-act="bake">구웠어요 · 재고 차감</button>'}
    </div>
  </div>`;
  drawTags();
  drawPhotos();
  recompute();
}

function drawTags() {
  $('#tagbox').innerHTML = draft.tags.map((t, n) => `<span class="tag">#${esc(t)} <button class="x" data-act="delTag" data-n="${n}" aria-label="태그 삭제" style="padding:0 2px">×</button></span>`).join('')
    + '<input id="tagIn" placeholder="태그 입력 후 Enter" style="width:170px" aria-label="태그 추가">';
  $('#tagIn').onkeydown = (e) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    if (e.isComposing) return;
    e.preventDefault();
    addTag(e.target.value);
  };
  $('#tagIn').onblur = (e) => { if (e.target.value.trim()) addTag(e.target.value, false); };
}
function addTag(v, refocus = true) {
  const t = v.replace(/[#,]/g, '').trim();
  if (t && !draft.tags.includes(t)) draft.tags.push(t);
  drawTags();
  if (refocus) $('#tagIn').focus();
}
function drawPhotos() {
  $('#photos').innerHTML = draft.photos.map((p, n) => `<div class="p"><img src="${esc(photoSrc(p))}" alt="빵 사진 ${n + 1}"><button class="x" data-act="delPhoto" data-n="${n}" aria-label="사진 삭제">×</button></div>`).join('')
    + '<label class="add"><input type="file" id="photoIn" accept="image/*" multiple>사진 추가</label>';
  $('#photoIn').onchange = async (e) => {
    for (const f of e.target.files) {
      try { toast('사진을 올리는 중입니다'); draft.photos.push(await storePhoto(f)); } catch (err) { toast(err.message); }
    }
    drawPhotos();
  };
}

function recompute() {
  const c = calcRecipe(draft);
  draft.items.forEach((it, n) => {
    const row = $(`[data-row="${n}"]`, view), i = ing(it.ingredientId);
    $('.c-bp', row).textContent = bp(it.qty, c.flour);
    $('.c-unit', row).textContent = i ? fmt(num(i.unitCost)) + '원' : '';
    $('.c-amt', row).textContent = i ? won(num(it.qty) * num(i.unitCost)) : '';
  });
  const sr = $('[data-row="starter"]', view);
  $('.c-bp', sr).textContent = bp(draft.starterQty, c.flour);
  $('.c-unit', sr).textContent = fmt(c.sc.unitCost) + '원';
  $('.c-amt', sr).textContent = won(num(draft.starterQty) * c.sc.unitCost);
  $('#scKind').textContent = `밀가루 ${fmt(c.sc.ff * 100, 0)}% · 물 ${fmt((1 - c.sc.ff) * 100, 0)}%`;
  $('#mHyd').textContent = c.hyd == null ? '-' : fmt(c.hyd) + '%';
  $('#mHydD').textContent = c.hyd == null ? '' : `물 ${fmt(c.W)}g ÷ 밀가루 ${fmt(c.F)}g`;
  $('#mF').textContent = fmt(c.F) + 'g';
  $('#mT').textContent = fmt(c.total) + 'g';
  $('#mC').textContent = won(c.cost);
}

function editorInput(e) {
  const t = e.target, d = draft;
  if (t.dataset.f) d[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
  else if (t.dataset.i != null) d.items[+t.dataset.i][t.dataset.k] = t.value;
  else if (t.dataset.s != null) d.steps[+t.dataset.s][t.dataset.k] = t.value;
  else return;
  if (t.dataset.f === 'date' || t.dataset.f === 'breadType') $('[data-f="title"]', view).placeholder = `${d.date} ${d.breadType || '빵'}`;
  recompute();
}

function persistDraft() {
  const d = draft;
  if (!d.date) d.date = today();
  d.title = d.title.trim() || `${d.date} ${d.breadType.trim() || '빵'}`;
  d.breadType = d.breadType.trim();
  d.items = d.items.filter((it) => it.ingredientId || num(it.qty) > 0);
  d.steps = d.steps.filter((s) => s.text.trim() || s.at.trim());
  d.updatedAt = new Date().toISOString();
  if (!d.id) { d.id = `${d.date}-${uid()}`; d.createdAt = d.updatedAt; db.recipes.push(clone(d)); }
  else db.recipes[db.recipes.findIndex((r) => r.id === d.id)] = clone(d);
}
const shareUrl = (id) => `${location.origin}${location.pathname}#/p/${id}`;
async function copyShare(id) {
  try { await navigator.clipboard.writeText(shareUrl(id)); toast('글 주소를 복사했습니다'); } catch { prompt('글 주소', shareUrl(id)); }
}

async function editorAction(act, el) {
  const d = draft, n = +el.dataset.n;
  switch (act) {
    case 'addItem': d.items.push({ ingredientId: '', qty: '' }); return drawEditor();
    case 'delItem': d.items.splice(n, 1); return drawEditor();
    case 'addStep': d.steps.push({ text: '', at: '' }); return drawEditor();
    case 'delStep': d.steps.splice(n, 1); return drawEditor();
    case 'now': d.steps[n].at = stamp(); $(`[data-s="${n}"][data-k="at"]`, view).value = d.steps[n].at; return;
    case 'delTag': d.tags.splice(n, 1); return drawTags();
    case 'delPhoto': d.photos.splice(n, 1); return drawPhotos();
    case 'scale': {
      const m = el.dataset.m ? num(el.dataset.m) : num($('#mx').value);
      if (!(m > 0)) return toast('0보다 큰 배수를 입력하세요');
      const sc = (v) => (v === '' ? '' : String(Math.round(num(v) * m * 10) / 10));
      d.items.forEach((it) => { it.qty = sc(it.qty); });
      d.starterQty = sc(d.starterQty);
      return drawEditor();
    }
    case 'import': {
      const src = db.recipes.find((r) => r.id === $('#impSel').value);
      if (!src) return;
      const wantI = $('#impI').checked, wantS = $('#impS').checked;
      if (!wantI && !wantS) return toast('재료나 공정 중 하나는 선택하세요');
      if (wantI) { d.items = clone(src.items); d.starterQty = src.starterQty; }
      if (wantS) d.steps = src.steps.map((s) => ({ text: s.text, at: '' }));
      drawEditor();
      return toast(`"${src.title}"에서 가져왔습니다`);
    }
    case 'save': {
      persistDraft();
      if (await commit(`레시피 저장: ${d.title}`)) { location.hash === `#/r/${d.id}` ? drawEditor() : location.replace(`#/r/${d.id}`); }
      return;
    }
    case 'share': return copyShare(d.id);
    case 'delete': {
      if (!confirm(`"${d.title}" 레시피를 삭제할까요? 이미 차감한 재고는 되돌리지 않습니다.`)) return;
      db.recipes = db.recipes.filter((r) => r.id !== d.id);
      if (await commit(`레시피 삭제: ${d.title}`, '삭제했습니다')) location.hash = '#/';
      return;
    }
    case 'bake': {
      // 물은 재고로 관리하지 않으므로 차감하지 않는다
      const used = d.items.filter((it) => ing(it.ingredientId) && ing(it.ingredientId).kind !== 'water' && num(it.qty) > 0);
      if (!used.length) return toast('재료와 양을 먼저 입력하세요');
      const short = used.filter((it) => num(ing(it.ingredientId).stock) < num(it.qty)).map((it) => ing(it.ingredientId).name);
      const msg = short.length ? `재고가 부족한 재료가 있습니다: ${short.join(', ')}\n그래도 차감할까요? (재고가 0 아래로 내려갑니다)` : '재료를 재고에서 차감할까요?';
      if (!confirm(msg)) return;
      persistDraft();
      const cost = calcRecipe(d).cost;
      const deductions = used.map((it) => ({ ingredientId: it.ingredientId, qty: num(it.qty) }));
      deductions.forEach((x) => addStock(x.ingredientId, -x.qty, `레시피: ${d.title}`));
      d.baked = { at: stamp(), cost, deductions };
      db.recipes[db.recipes.findIndex((r) => r.id === d.id)] = clone(d);
      if (await commit(`구움: ${d.title}`, '재고에서 차감했습니다')) { location.hash === `#/r/${d.id}` ? drawEditor() : location.replace(`#/r/${d.id}`); }
      return;
    }
    case 'unbake': {
      if (!confirm('차감했던 재고를 되돌릴까요?')) return;
      d.baked.deductions.forEach((x) => addStock(x.ingredientId, x.qty, `차감 취소: ${d.title}`));
      d.baked = null;
      persistDraft();
      if (await commit(`구움 취소: ${d.title}`, '재고를 되돌렸습니다')) drawEditor();
      return;
    }
  }
}

// ---------- 공개 글 ----------
function viewPost(id) {
  renderChrome('recipes');
  const r = db.recipes.find((x) => x.id === id && (canEdit() || x.public));
  if (!r) { view.innerHTML = '<div class="empty"><img src="img/cat-bread.png" alt=""><p>글을 찾을 수 없습니다. 비공개이거나 아직 게시 중일 수 있습니다.</p><a class="btn" href="#/">목록으로</a></div>'; return; }
  const c = calcRecipe(r);
  view.innerHTML = `<article class="card post">
    ${canEdit() && !r.public ? '<p class="note" style="margin:0 0 10px">비공개 레시피입니다. 방문자에게는 보이지 않습니다.</p>' : ''}
    <div class="row-head"><h2>${esc(r.title)}</h2><span class="grow"></span>
      ${r.public ? '<button class="mini blue" id="shareBtn">주소 복사</button>' : ''}${canEdit() ? `<a class="btn mini" href="#/r/${esc(r.id)}">수정</a>` : ''}</div>
    <p class="sub" style="margin:0 0 6px">${esc(r.date)}${r.breadType ? ` · ${esc(r.breadType)}` : ''}${c.hyd != null ? ` · 수분율 ${fmt(c.hyd)}%` : ''}</p>
    <div class="tags">${(r.tags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join('')}</div>
    ${(r.photos || []).map((p) => `<img class="big" src="${esc(photoSrc(p))}" alt="${esc(r.title)} 사진">`).join('')}
    ${r.review ? `<p class="review">${esc(r.review)}</p>` : ''}
    <h3 style="margin-top:14px">재료</h3>
    <div class="tbl">
      <div class="tr h" style="grid-template-columns:minmax(0,1.6fr) 1fr 1fr"><span>재료</span><span class="r">양</span><span class="r">베이커스%</span></div>
      ${r.items.filter((it) => ing(it.ingredientId)).map((it) => `<div class="tr" style="grid-template-columns:minmax(0,1.6fr) 1fr 1fr"><span>${esc(ing(it.ingredientId).name)}</span><span class="r">${fmt(num(it.qty))}g</span><span class="r">${bp(it.qty, c.flour)}</span></div>`).join('')}
      ${num(r.starterQty) > 0 ? `<div class="tr" style="grid-template-columns:minmax(0,1.6fr) 1fr 1fr"><span>스타터</span><span class="r">${fmt(num(r.starterQty))}g</span><span class="r">${bp(r.starterQty, c.flour)}</span></div>` : ''}
    </div>
    ${r.steps.length ? `<h3 style="margin-top:14px">공정</h3><div class="tbl">${r.steps.map((s, n) => `<div class="tr" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="sub">${n + 1}</span><span>${esc(s.text)}</span><span class="sub">${esc(s.at)}</span></div>`).join('')}</div>` : ''}
  </article>`;
  const sb = $('#shareBtn');
  if (sb) sb.onclick = () => copyShare(r.id);
}

// ---------- 재료 재고 ----------
const kindSelect = (v) => `<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

function viewIngredients() {
  renderChrome('ingredients');
  view.innerHTML = `<div class="card">
    <div class="row-head"><div class="hero"><img src="img/cat-ingredient.png" alt=""><h2>재료 재고</h2></div><span class="grow"></span>
      <button data-act="addIng">재료 추가</button><button class="go" data-act="buy">구매 추가</button></div>
    <div class="tbl">
      <div class="tr tg h"><span>재료</span><span>재고</span><span>g당 단가</span><span></span></div>
      ${db.ingredients.map((i) => `<div class="tr tg">
        <span>${esc(i.name)}<span class="kind">${KIND[i.kind]}</span></span>
        <span>${i.kind === 'water' ? '<span class="sub">관리 안 함</span>' : `${fmt(num(i.stock))}g ${num(i.stock) <= num(i.low) ? '<span class="badge warn">부족</span>' : ''}`}</span>
        <span>${fmt(num(i.unitCost))}원</span>
        <span><button class="mini" data-act="editIng" data-id="${esc(i.id)}">수정</button> <button class="mini" data-act="logIng" data-id="${esc(i.id)}">이력</button></span></div>`).join('')}
    </div>
    <p class="sub" style="margin:10px 0 0">물처럼 사지 않는 재료는 단가를 0원으로 두면 됩니다. 재고가 "부족 기준" 이하이면 부족 표시가 붙습니다.</p>
  </div>`;
}

async function ingredientAction(act, el) {
  const i = ing(el.dataset.id);
  if (act === 'addIng') {
    dialog('재료 추가', `
      <label class="f"><span>이름</span><input name="name" placeholder="무염버터" required></label>
      <label class="f"><span>분류</span>${kindSelect('other')}</label>
      <label class="f"><span>현재 재고(g)</span><input name="stock" type="number" step="any" min="0" value="0"></label>
      <label class="f"><span>g당 단가(원)</span><input name="unitCost" type="number" step="any" min="0" value="0"></label>
      <label class="f"><span>부족 기준(g)</span><input name="low" type="number" step="any" min="0" value="0"></label>`, async (f) => {
      const name = f.name.trim();
      if (!name) return '이름을 입력하세요';
      if (db.ingredients.some((x) => x.name === name)) return '같은 이름의 재료가 이미 있습니다';
      const it = { id: uid(), name, kind: f.kind, stock: 0, unitCost: num(f.unitCost), low: num(f.low) };
      db.ingredients.push(it);
      addStock(it.id, num(f.stock), '처음 등록');
      await commit(`재료 추가: ${name}`);
      viewIngredients();
    });
  } else if (act === 'buy') {
    dialog('구매 추가', `
      <label class="f"><span>재료</span><select name="id">${db.ingredients.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f"><span>구매량(g)</span><input name="qty" type="number" step="any" min="0" placeholder="1000" required></label>
      <label class="f"><span>구매 금액(원)</span><input name="price" type="number" step="any" min="0" placeholder="4300" required></label>
      <label class="f"><span>구매일</span><input name="date" type="date" value="${today()}"></label>`, async (f) => {
      const it = ing(f.id), qty = num(f.qty), price = num(f.price);
      if (!it) return '재료를 고르세요';
      if (!(qty > 0)) return '구매량을 0보다 크게 입력하세요';
      const old = Math.max(num(it.stock), 0);
      it.unitCost = Math.round(((old * num(it.unitCost) + price) / (old + qty)) * 100) / 100;
      addStock(it.id, qty, `구매 ${f.date} · ${won(price)}`);
      await commit(`구매: ${it.name} ${qty}g`);
      viewIngredients();
    }, '추가');
  } else if (act === 'editIng' && i) {
    const form = dialog(`${i.name} 수정`, `
      <label class="f"><span>이름</span><input name="name" value="${esc(i.name)}" required></label>
      <label class="f"><span>분류</span>${kindSelect(i.kind)}</label>
      <label class="f"><span>현재 재고(g)</span><input name="stock" type="number" step="any" value="${num(i.stock)}"></label>
      <label class="f"><span>g당 단가(원)</span><input name="unitCost" type="number" step="any" min="0" value="${num(i.unitCost)}"></label>
      <label class="f"><span>부족 기준(g)</span><input name="low" type="number" step="any" min="0" value="${num(i.low)}"></label>
      <div><button type="button" class="danger mini" id="delIng">이 재료 삭제</button></div>`, async (f) => {
      if (!f.name.trim()) return '이름을 입력하세요';
      i.name = f.name.trim(); i.kind = f.kind; i.unitCost = num(f.unitCost); i.low = num(f.low);
      addStock(i.id, num(f.stock) - num(i.stock), '수동 수정');
      await commit(`재료 수정: ${i.name}`);
      viewIngredients();
    });
    $('#delIng', form).onclick = async () => {
      const used = db.recipes.filter((r) => r.items.some((it) => it.ingredientId === i.id)).length;
      if (!confirm(used ? `${used}개 레시피에서 쓰는 재료입니다. 삭제하면 그 레시피의 해당 줄이 계산에서 빠집니다. 삭제할까요?` : `${i.name}을(를) 삭제할까요?`)) return;
      db.ingredients = db.ingredients.filter((x) => x.id !== i.id);
      dlg.close();
      await commit(`재료 삭제: ${i.name}`, '삭제했습니다');
      viewIngredients();
    };
  } else if (act === 'logIng' && i) {
    const rows = db.stockLog.filter((l) => l.ingredientId === i.id).slice(-40).reverse();
    dialog(`${i.name} 재고 이력`, rows.length ? `<div class="tbl">${rows.map((l) => `<div class="tr" style="grid-template-columns:128px 70px minmax(0,1fr);font-size:13px"><span class="sub">${esc(l.at)}</span><span class="r">${l.delta > 0 ? '+' : ''}${fmt(l.delta)}g</span><span>${esc(l.reason)}</span></div>`).join('')}</div>` : '<p class="sub">아직 이력이 없습니다.</p>');
  }
}

// ---------- 스타터 ----------
function viewStarter() {
  renderChrome('starter');
  const s = db.starter;
  const flourIngs = db.ingredients.filter((i) => i.kind === 'flour');
  const last = parseStamp(s.log[0]?.at);
  const hrs = last ? Math.max(0, Math.round((Date.now() - last) / 36e5)) : null;
  view.innerHTML = `<div class="card">
    <div class="row-head"><div class="hero"><img src="img/cat-starter.png" alt=""><div><h2>스타터</h2>${hrs != null ? `<span class="sub">마지막 리프레시 후 ${hrs}시간</span>` : ''}</div></div></div>
    <div class="row-head">
      <label class="chk"><input type="radio" name="smode" value="base" ${s.mode === 'base' ? 'checked' : ''}> 기본 레시피</label>
      <label class="chk"><input type="radio" name="smode" value="x" ${s.mode === 'x' ? 'checked' : ''}> 1:x:x</label>
    </div>
    <div class="grid gauto">
      <label class="f"><span>만들 스타터 총량(g)</span><input type="number" step="any" min="0" data-sf="total" value="${esc(s.total)}"></label>
      ${s.mode === 'x' ? `<label class="f"><span>씨르방(g)</span><input type="number" step="any" min="0" data-sf="seed" value="${esc(s.seed)}"></label>`
        : `<label class="f"><span>씨르방 배합</span><input type="number" step="any" min="0" data-sb="seed" value="${esc(s.base.seed)}"></label>
           <label class="f"><span>물 배합</span><input type="number" step="any" min="0" data-sb="water" value="${esc(s.base.water)}"></label>`}
    </div>
    <div class="tbl" style="margin-top:10px">
      <div class="tr tf h"><span>밀가루</span><span>${s.mode === 'base' ? '배합' : '비율'}</span><span></span></div>
      ${s.flours.map((f, n) => `<div class="tr tf">
        <select data-fl="${n}" data-k="ingredientId" aria-label="밀가루 종류"><option value="">밀가루 선택</option>${flourIngs.map((i) => `<option value="${esc(i.id)}" ${i.id === f.ingredientId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
        <input type="number" step="any" min="0" data-fl="${n}" data-k="ratio" value="${esc(f.ratio)}" aria-label="비율">
        <button class="x" data-act="delFlour" data-n="${n}" aria-label="밀가루 삭제">×</button></div>`).join('')}
    </div>
    <button class="mini" data-act="addFlour" style="margin-top:8px">밀가루 종류 추가</button>
    <p class="err" id="sErr" style="margin-top:8px"></p>
    <div class="mets" id="sOut"></div>
    <div class="box row-head" style="margin:12px 0 0"><span id="sDesc" class="grow"></span>
      <button data-act="saveStarter">배합 저장</button><button class="go" data-act="refresh">리프레시</button></div>
  </div>
  <div class="card">
    <div class="row-head"><h3>리프레시 기록</h3></div>
    ${s.log.length ? `<div class="tbl">${s.log.slice(0, 60).map((l, n) => `<div class="tr tl">
      <span>${esc(l.at)}</span>
      <span class="sub">${l.mode === 'base' ? '기본 레시피' : `1 : ${fmt(l.flour / l.seed)} : ${fmt(l.water / l.seed)}`} · 총 ${fmt(l.total)}g · ${l.flours.map((f) => `${esc(f.name)} ${fmt(f.g)}g`).join(', ')}, 물 ${fmt(l.water)}g</span>
      <span><button class="mini" data-act="undoRefresh" data-n="${n}">취소</button></span></div>`).join('')}</div>` : '<p class="sub">아직 기록이 없습니다. 리프레시 버튼을 누르면 일시와 사용량이 쌓입니다.</p>'}
  </div>`;
  drawStarterOut();
}
function drawStarterOut() {
  const s = db.starter, p = starterPlan();
  const err = $('#sErr');
  if (!p) {
    err.textContent = s.mode === 'x' ? '씨르방은 0보다 크고 총량보다 작아야 합니다.' : '총량과 배합을 입력하세요.';
    $('#sOut').innerHTML = ''; $('#sDesc').textContent = '';
    return;
  }
  err.textContent = '';
  $('#sOut').innerHTML = `<div class="met">씨르방<b>${fmt(p.seed)}g</b></div>`
    + p.flours.map((f) => `<div class="met">${esc(f.name)}<b>${fmt(f.g)}g</b></div>`).join('')
    + `<div class="met">물<b>${fmt(p.water)}g</b></div>`;
  $('#sDesc').textContent = `배율 1 : ${fmt(p.flour / p.seed)} : ${fmt(p.water / p.seed)} · 스타터 수분율 ${p.flour > 0 ? fmt((p.water / p.flour) * 100) : '-'}% · 리프레시하면 밀가루 ${fmt(p.flour)}g이 재고에서 빠집니다`;
}
function starterInput(e) {
  const t = e.target, s = db.starter;
  if (t.name === 'smode') { s.mode = t.value; if (s.mode === 'x' && !(num(s.seed) > 0)) s.seed = 10; return viewStarter(); }
  if (t.dataset.sf) s[t.dataset.sf] = t.value;
  else if (t.dataset.sb) s.base[t.dataset.sb] = t.value;
  else if (t.dataset.fl != null) s.flours[+t.dataset.fl][t.dataset.k] = t.value;
  else return;
  drawStarterOut();
}
async function starterAction(act, el) {
  const s = db.starter, n = +el.dataset.n;
  if (act === 'addFlour') { s.flours.push({ ingredientId: '', ratio: 0 }); return viewStarter(); }
  if (act === 'delFlour') { s.flours.splice(n, 1); return viewStarter(); }
  if (act === 'saveStarter') { await commit('스타터 배합 저장'); return; }
  if (act === 'refresh') {
    const p = starterPlan();
    if (!p) return toast('총량과 배합을 먼저 확인하세요');
    if (!p.flours.length) return toast('밀가루를 한 종류 이상 고르세요');
    p.flours.forEach((f) => addStock(f.ingredientId, -f.g, '스타터 리프레시'));
    s.log.unshift({ id: uid(), at: stamp(), mode: s.mode, ...p });
    await commit('스타터 리프레시', '리프레시를 기록했습니다');
    return viewStarter();
  }
  if (act === 'undoRefresh') {
    const l = s.log[n];
    if (!l || !confirm(`${l.at} 리프레시 기록을 지우고 밀가루 재고를 되돌릴까요?`)) return;
    l.flours.forEach((f) => addStock(f.ingredientId, f.g, '리프레시 취소'));
    s.log.splice(n, 1);
    await commit('스타터 리프레시 취소', '기록을 지웠습니다');
    return viewStarter();
  }
}

// ---------- 설정 ----------
function viewSettings() {
  renderChrome('settings');
  const state = { github: 'GitHub 저장소에 저장 중', local: '연습 모드 (이 브라우저에만 저장)', viewer: '읽기 전용' }[mode()];
  view.innerHTML = `<div class="card">
    <div class="row-head"><h2>설정</h2><span class="grow"></span><span class="badge">${state}</span></div>
    <form id="cfgForm" class="grid" style="gap:10px">
      <div class="grid gauto">
        <label class="f"><span>GitHub 사용자</span><input name="owner" value="${esc(cfg.owner)}" required></label>
        <label class="f"><span>저장소</span><input name="repo" value="${esc(cfg.repo)}" required></label>
        <label class="f"><span>브랜치</span><input name="branch" value="${esc(cfg.branch)}" required></label>
      </div>
      <label class="f"><span>개인 액세스 토큰</span><input name="token" type="password" value="${esc(cfg.token)}" placeholder="github_pat_…" autocomplete="off"></label>
      <p class="sub" style="margin:0">토큰은 이 브라우저에만 저장되고, GitHub 에 데이터를 저장할 때만 쓰입니다. GitHub 의 Settings → Developer settings → Fine-grained tokens 에서 이 저장소만 선택하고 Contents 권한을 "Read and write"로 준 토큰을 만들어 넣으세요.</p>
      <div class="row-head" style="margin:0"><button class="go" type="submit">저장하고 다시 불러오기</button><button type="button" id="clrTok">토큰 지우기</button><span class="grow"></span><button type="button" id="exp">데이터 내려받기</button></div>
    </form></div>`;
  $('#cfgForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    cfg = { owner: f.owner.trim(), repo: f.repo.trim(), branch: f.branch.trim() || 'main', token: f.token.trim() };
    localStorage.setItem(LS_CFG, JSON.stringify(cfg));
    await boot();
    if (!loadError) toast('설정을 저장했습니다');
  };
  $('#clrTok').onclick = async () => { cfg.token = ''; localStorage.setItem(LS_CFG, JSON.stringify(cfg)); await boot(); toast('토큰을 지웠습니다'); };
  $('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    a.download = `dabansa-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
}

// ---------- 라우터 ----------
let current = '';
function route() {
  const [, a, b] = (location.hash.replace(/^#/, '') || '/').split('/');
  window.scrollTo(0, 0);
  if (a === 'p' && b) { current = 'post'; return viewPost(decodeURIComponent(b)); }
  if (a === 'settings') { current = 'settings'; return viewSettings(); }
  if (canEdit()) {
    if (a === 'r' && b) { current = 'editor'; return viewEditor(decodeURIComponent(b)); }
    if (a === 'ingredients') { current = 'ingredients'; return viewIngredients(); }
    if (a === 'starter') { current = 'starter'; return viewStarter(); }
  }
  current = 'list';
  viewList();
}
view.addEventListener('input', (e) => {
  if (current === 'editor') editorInput(e);
  else if (current === 'starter') starterInput(e);
});
view.addEventListener('change', (e) => { if (current === 'starter' && e.target.name === 'smode') starterInput(e); });
view.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  const act = el.dataset.act;
  if (current === 'editor') editorAction(act, el);
  else if (current === 'ingredients') ingredientAction(act, el);
  else if (current === 'starter') starterAction(act, el);
});
window.addEventListener('hashchange', route);

let loadError = '';
async function boot() {
  loadError = '';
  try { await loadDb(); } catch (e) { loadError = e.message; db = emptyDb(); }
  route();
}
boot();
