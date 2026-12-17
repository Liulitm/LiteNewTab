// 便签：桌面上可以放多张浮层，每张能拖、能改大小、能折叠、能固定。
// 位置和尺寸存像素（它是浮在桌面上的物件，不像搜索框那样跟着布局走），
// 显示时会夹到可视区内，换显示器也不会跑到看不见的地方。
// 每张各占一个键（n:<id>），只存本机。
// 大小、透明度、模糊、圆角这些外观参数是全局的，在设置 → 便签里调，存在 settings.note 里。
//
// 边缘吸附：拖动时把便签的左边/中线/右边（上下同理）和屏幕边缘、其它便签的
// 对应边比一遍，差距在 SNAP 以内就吸过去，同时画一条参考线说明对齐到哪。

import { store } from './store.js';

const PREFIX = 'n:';
// 老版本只有一张便签，存在这个键里。读到就迁移成 n:<id>
const LEGACY_KEY = 'n:note';
const MIN_W = 200;
const MIN_H = 120;
const SAVE_DELAY = 300;
// 拖动时离对齐位置多近才吸附（像素）
const SNAP = 8;
// 屏幕四周留的边距
const EDGE = 8;
// 新建便签逐张往右下错开的距离
const CASCADE = 28;

const notes = new Map();   // id -> { el, state, saved }
let saveTimers = new Map();
let zTop = 15;
let seq = 0;
// 批量重载便签（导入备份、恢复出厂）期间先不响应 storage 变化
let loading = false;
const clone = (v) => structuredClone(v);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 设置里的默认值，读的时候兜一下底，避免老配置缺字段
function cfg() {
  const n = (store.state && store.state.settings && store.state.settings.note) || {};
  return {
    width: clamp(Number(n.width) || 300, MIN_W, 1200),
    height: clamp(Number(n.height) || 320, MIN_H, 1200),
    opacity: clamp(Number(n.opacity ?? 0.32), 0, 1),
    blur: clamp(Number(n.blur ?? 18), 0, 60),
    radius: clamp(Number(n.radius ?? 16), 0, 40),
    shadow: clamp(Number(n.shadow ?? 0.22), 0, 1),
  };
}

function uid() {
  seq += 1;
  return Date.now().toString(36) + seq.toString(36);
}

// 把存储里读到的对象补成一张完整的便签，字段类型不对就退回默认值
function sanitize(id, raw) {
  const c = cfg();
  const v = raw && typeof raw === 'object' ? raw : {};
  const num = (val, def) => {
    if (val === null || val === undefined || val === '') return def;
    const n = Number(val);
    return Number.isFinite(n) ? n : def;
  };
  const z = Number(v.z);
  return {
    id,
    x: num(v.x, 0),
    y: num(v.y, 0),
    w: Math.max(MIN_W, num(v.w, c.width)),
    h: Math.max(MIN_H, num(v.h, c.height)),
    title: typeof v.title === 'string' ? v.title : '',
    body: typeof v.body === 'string' ? v.body : '',
    collapsed: !!v.collapsed,
    pinned: !!v.pinned,
    z: Number.isFinite(z) && z > 0 ? z : ++zTop,
    created: num(v.created, Date.now()),
  };
}

function blank(id) {
  return sanitize(id, {});
}

// 新建的便签一张张往右下错开，不会完全重合
function defaultPos(w, h) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const n = notes.size;
  const x = Math.round(vw - w - 32 - (n % 6) * CASCADE);
  const y = Math.round(Math.min(vh * 0.18, 200) + (n % 6) * CASCADE);
  return { x, y };
}

// 便签可用区域的下边界：让出底部 Dock 那一条。
// Dock 是常驻可交互的元素，便签压上去会挡住它；而且便签自己的右下角把手正好被 Dock 盖住，
// 抓都抓不到。Dock 收起来的时候（body.dock-hidden，靠 .dock 自己的 transform 移出屏幕）
// 那块地方是空的，就把整个视口还给便签。
function bottomLimit() {
  const vh = window.innerHeight;
  if (document.body.classList.contains('dock-hidden')) return vh - EDGE;
  const wrap = document.querySelector('.dock-wrap');
  if (wrap) {
    const top = wrap.getBoundingClientRect().top;
    if (top > 0 && top < vh) return Math.max(EDGE + MIN_H, Math.round(top) - 12);
  }
  return vh - EDGE;
}

// 把便签夹回可视区。缩小窗口或换小屏幕后，旧坐标可能已经在屏幕外了
function clampIntoView(s) {
  const vw = window.innerWidth;
  const bottom = bottomLimit();
  const w = clamp(Number(s.w) || cfg().width, MIN_W, vw - 16);
  const h = clamp(Number(s.h) || cfg().height, MIN_H, Math.max(MIN_H, bottom - EDGE));
  return {
    ...s,
    w,
    h,
    x: clamp(Number(s.x) || 0, EDGE, Math.max(EDGE, vw - w - EDGE)),
    y: clamp(Number(s.y) || 0, EDGE, Math.max(EDGE, bottom - h)),
  };
}

// ---------- 存储 ----------

async function loadAll() {
  const raw = await chrome.storage.local.get(null);
  const out = [];

  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith(PREFIX) || k === LEGACY_KEY) continue;
    if (!v || typeof v !== 'object') continue;
    out.push(sanitize(k.slice(PREFIX.length), v));
  }

  // 老版本的单独一张便签：迁过来，然后把旧键删掉
  const legacy = raw[LEGACY_KEY];
  if (legacy && typeof legacy === 'object') {
    const id = uid();
    out.push(sanitize(id, legacy));
    await chrome.storage.local.remove(LEGACY_KEY);
  }

  // 层级按存的顺序恢复，最后一张在最上面
  out.sort((a, b) => (a.z || 0) - (b.z || 0));
  for (const s of out) s.z = ++zTop;
  return out;
}

// 写一次并记下「这一份已经落盘」，和内存里的 state 一比就知道哪些字段还没存
function persist(id, snapshot) {
  return chrome.storage.local
    .set({ [PREFIX + id]: snapshot })
    .then(() => {
      const cur = notes.get(id);
      if (cur) cur.saved = clone(snapshot);
    })
    .catch(() => {});
}

function save(id) {
  clearTimeout(saveTimers.get(id));
  saveTimers.set(
    id,
    setTimeout(() => {
      saveTimers.delete(id);
      const n = notes.get(id);
      if (n) persist(id, clone(n.state));
    }, SAVE_DELAY)
  );
}

// 立即写一次，不等防抖。删除、折叠、固定这类一次性动作走这里
async function saveNow(id) {
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  const n = notes.get(id);
  if (!n) return;
  await persist(id, clone(n.state));
}

async function removeStored(id) {
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  await chrome.storage.local.remove(PREFIX + id);
}

// ---------- 参考线 ----------

let guides = null;

function ensureGuides() {
  if (guides) return guides;
  const v = document.createElement('div');
  v.className = 'note-guide v';
  const h = document.createElement('div');
  h.className = 'note-guide h';
  document.body.append(v, h);
  guides = { v, h };
  return guides;
}

function showGuides(gx, gy) {
  const g = ensureGuides();
  if (gx === null) g.v.classList.remove('on');
  else {
    g.v.style.left = gx + 'px';
    g.v.classList.add('on');
  }
  if (gy === null) g.h.classList.remove('on');
  else {
    g.h.style.top = gy + 'px';
    g.h.classList.add('on');
  }
}

function hideGuides() {
  if (!guides) return;
  guides.v.classList.remove('on');
  guides.h.classList.remove('on');
}

// ---------- 吸附 ----------

// 在一个轴上算吸附。proposed 是自由拖动到的起点坐标，size 是便签在这个轴上的长度，
// viewSize 是窗口在这个轴上的长度，others 是其它便签的 [{ start, size }]。
// 返回吸附后的起点坐标和参考线位置（没吸附时 guide 为 null）。
function snapAxis(proposed, size, viewSize, others) {
  const anchors = [0, size / 2, size];
  const targets = [
    { pos: EDGE, edge: true },
    { pos: viewSize - EDGE, edge: true },
  ];
  for (const o of others) {
    targets.push({ pos: o.start }, { pos: o.start + o.size / 2 }, { pos: o.start + o.size });
  }

  let best = null;
  for (const t of targets) {
    for (const a of anchors) {
      const delta = t.pos - (proposed + a);
      if (Math.abs(delta) > SNAP) continue;
      // 屏幕边缘的参考线没意义（贴边一眼能看出来），只给便签对齐画线
      const guide = t.edge ? null : t.pos;
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, guide };
    }
  }
  if (!best) return { value: proposed, guide: null };
  return { value: proposed + best.delta, guide: best.guide };
}

// 改大小时也吸附：拿便签的「右边缘 / 下边缘」去比屏幕边和其它便签的边，
// 差得不多就把宽高定到那条线上。这样拖出来的尺寸能和旁边那张一样宽、一样高。
// proposedEdge 是自由拖到的右边缘（或下边缘）坐标，viewSize 是窗口在这个轴上的长度，
// others 是其它便签的 [{ start, size }]。返回吸附后的边缘坐标和参考线位置。
function snapSizeAxis(proposedEdge, viewSize, others) {
  const targets = [{ pos: viewSize - EDGE, edge: true }];
  for (const o of others) {
    targets.push({ pos: o.start }, { pos: o.start + o.size / 2 }, { pos: o.start + o.size });
  }

  let best = null;
  for (const t of targets) {
    const delta = t.pos - proposedEdge;
    if (Math.abs(delta) > SNAP) continue;
    const guide = t.edge ? null : t.pos;
    if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, guide };
  }
  if (!best) return { edge: proposedEdge, guide: null };
  return { edge: proposedEdge + best.delta, guide: best.guide };
}

function otherBoxes(exceptId) {
  const xs = [];
  const ys = [];
  for (const [id, n] of notes) {
    if (id === exceptId) continue;
    const s = n.state;
    const h = s.collapsed ? n.el.offsetHeight : s.h;
    xs.push({ start: s.x, size: s.w });
    ys.push({ start: s.y, size: h });
  }
  return { xs, ys };
}

// ---------- 渲染 ----------

function build(id) {
  const box = document.createElement('section');
  box.className = 'note';
  box.dataset.noteId = id;
  box.setAttribute('aria-label', '便签');

  const head = document.createElement('header');
  head.className = 'note-head';

  const title = document.createElement('input');
  title.className = 'note-title';
  title.type = 'text';
  title.placeholder = '标题';
  title.maxLength = 80;
  title.spellcheck = false;

  const actions = document.createElement('div');
  actions.className = 'note-actions';

  // 固定：钉住位置和大小，防止误拖。钉住后仍然能编辑、收起、删除
  const pin = document.createElement('button');
  pin.className = 'note-btn note-pin';
  pin.type = 'button';
  pin.title = '固定位置';
  pin.setAttribute('aria-label', '固定位置');
  pin.innerHTML =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path class="note-pin-head" d="M9 3h6l-.9 6.3 2.9 2.9v1.8H7v-1.8l2.9-2.9L9 3Z"></path>' +
    '<path d="M12 14v7"></path></svg>';

  const fold = document.createElement('button');
  fold.className = 'note-btn note-fold';
  fold.type = 'button';
  fold.title = '收起';
  fold.setAttribute('aria-label', '收起');
  fold.innerHTML =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round"><path d="M5 12h14"></path></svg>';

  const del = document.createElement('button');
  del.className = 'note-btn note-del';
  del.type = 'button';
  del.title = '删除';
  del.setAttribute('aria-label', '删除');
  del.innerHTML =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"></path></svg>';

  actions.append(pin, fold, del);
  head.append(title, actions);

  const body = document.createElement('textarea');
  body.className = 'note-body';
  body.placeholder = '写点什么…';
  body.spellcheck = false;

  const grip = document.createElement('div');
  grip.className = 'note-grip';
  grip.title = '拖动改大小';

  box.append(head, body, grip);
  return box;
}

function paint(id) {
  const n = notes.get(id);
  if (!n) return;
  const { el, state: s } = n;
  const c = cfg();

  el.style.left = s.x + 'px';
  el.style.top = s.y + 'px';
  el.style.width = s.w + 'px';
  el.style.height = s.collapsed ? '' : s.h + 'px';
  el.style.zIndex = s.z;
  el.style.setProperty('--note-opacity', c.opacity);
  el.style.setProperty('--note-blur', c.blur + 'px');
  el.style.setProperty('--note-radius', c.radius + 'px');
  el.style.setProperty('--note-shadow', c.shadow);
  el.classList.toggle('collapsed', !!s.collapsed);
  el.classList.toggle('pinned', !!s.pinned);

  const title = el.querySelector('.note-title');
  const body = el.querySelector('.note-body');
  if (title.value !== s.title) title.value = s.title;
  if (body.value !== s.body) body.value = s.body;

  const pin = el.querySelector('.note-pin');
  pin.title = s.pinned ? '取消固定' : '固定位置';
  pin.setAttribute('aria-label', pin.title);
  pin.classList.toggle('on', !!s.pinned);

  const fold = el.querySelector('.note-fold');
  fold.title = s.collapsed ? '展开' : '收起';
  fold.setAttribute('aria-label', fold.title);
  // 收起时把减号换成加号，一眼能看出点下去会展开
  fold.innerHTML = s.collapsed
    ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg>'
    : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round"><path d="M5 12h14"></path></svg>';

  // 收起后正文和把手都不显示，只剩一条标题栏
  body.hidden = !!s.collapsed;
  el.querySelector('.note-grip').hidden = !!s.collapsed;
}

// 点哪张哪张置顶
function bringToFront(id) {
  const n = notes.get(id);
  if (!n) return;
  if (n.state.z === zTop) return;
  n.state.z = ++zTop;
  n.el.style.zIndex = n.state.z;
  save(id);
}

// ---------- 拖动 / 改大小 ----------

function onPointerDown(e, id, kind) {
  if (e.button !== 0) return;
  const n = notes.get(id);
  if (!n) return;
  // 标题栏上的按钮不参与拖动
  if (kind === 'move' && e.target.closest('button')) return;
  // 固定后不能再拖动、改大小
  if (n.state.pinned) return;

  const { el, state } = n;
  const fromField = kind === 'move' && e.target.closest('input, textarea');
  // 点在标题输入框上时不能 preventDefault：那会拦掉浏览器把光标放进输入框的动作，
  // 结果就是标题永远点不进去。这里改成「移动超过阈值才算拖动」，没超过就让它正常聚焦。
  if (!fromField) e.preventDefault();

  const r = el.getBoundingClientRect();
  const start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
  let started = !fromField;

  const begin = () => {
    started = true;
    document.body.classList.add('note-moving');
    // 从输入框起手拖动时先让它失焦，免得边拖边把文字选中
    const a = document.activeElement;
    if (fromField && a && a.closest && a.closest('.note')) a.blur();
  };

  const move = (ev) => {
    const dx = ev.clientX - start.x;
    const dy = ev.clientY - start.y;
    if (!started) {
      if (Math.hypot(dx, dy) < 6) return;
      begin();
    }

    if (kind === 'move') {
      const vw = window.innerWidth;
      // 下边界要让出 Dock，否则便签能拖到 Dock 上面把它的右下角把手盖住
      const bottom = bottomLimit();
      const h = state.collapsed ? el.offsetHeight : state.h;
      // 先按自由拖动算，再交给 snapAxis 看要不要吸到某条边
      let px = clamp(Math.round(start.left + dx), EDGE, Math.max(EDGE, vw - state.w - EDGE));
      let py = clamp(Math.round(start.top + dy), EDGE, Math.max(EDGE, bottom - h));
      const others = otherBoxes(id);
      const sx = snapAxis(px, state.w, vw, others.xs);
      const sy = snapAxis(py, h, bottom, others.ys);
      px = clamp(Math.round(sx.value), EDGE, Math.max(EDGE, vw - state.w - EDGE));
      py = clamp(Math.round(sy.value), EDGE, Math.max(EDGE, bottom - h));
      state.x = px;
      state.y = py;
      el.style.left = px + 'px';
      el.style.top = py + 'px';
      showGuides(sx.guide, sy.guide);
    } else {
      const vw = window.innerWidth;
      // 缩放的下边界同样让出 Dock
      const limit = bottomLimit();
      const others = otherBoxes(id);
      // 先算自由拖到的右边缘和下边缘，再看要不要吸到某条线上
      let right = start.left + Math.round(start.w + dx);
      let edge = start.top + Math.round(start.h + dy);
      right = clamp(right, state.x + MIN_W, vw - EDGE);
      edge = clamp(edge, state.y + MIN_H, limit);
      const sw = snapSizeAxis(right, vw, others.xs);
      const sh = snapSizeAxis(edge, limit, others.ys);
      right = clamp(Math.round(sw.edge), state.x + MIN_W, vw - EDGE);
      edge = clamp(Math.round(sh.edge), state.y + MIN_H, limit);
      state.w = right - state.x;
      state.h = edge - state.y;
      el.style.width = state.w + 'px';
      el.style.height = state.h + 'px';
      showGuides(sw.guide, sh.guide);
    }
  };

  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    document.body.classList.remove('note-moving');
    hideGuides();
    if (started) save(id);
  };

  if (started) document.body.classList.add('note-moving');
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// ---------- 单张的增删 ----------

function mount(state) {
  const el = build(state.id);
  document.body.appendChild(el);
  notes.set(state.id, { el, state, saved: clone(state) });
  if (Number(state.z) > zTop) zTop = Number(state.z);
  bindOne(state.id);
  paint(state.id);
  return notes.get(state.id);
}

function bindOne(id) {
  const n = notes.get(id);
  if (!n) return;
  const { el } = n;

  const title = el.querySelector('.note-title');
  const body = el.querySelector('.note-body');

  title.addEventListener('input', () => {
    const cur = notes.get(id);
    if (!cur) return;
    cur.state.title = title.value;
    save(id);
  });
  body.addEventListener('input', () => {
    const cur = notes.get(id);
    if (!cur) return;
    cur.state.body = body.value;
    save(id);
  });

  // 在便签里打字时不要让主页的快捷键（/ 聚焦搜索框、方向键切图标）插进来
  for (const t of [title, body]) {
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        t.blur();
      }
    });
  }

  el.querySelector('.note-pin').addEventListener('click', () => {
    const cur = notes.get(id);
    if (!cur) return;
    cur.state.pinned = !cur.state.pinned;
    paint(id);
    saveNow(id);
  });

  el.querySelector('.note-fold').addEventListener('click', () => {
    const cur = notes.get(id);
    if (!cur) return;
    cur.state.collapsed = !cur.state.collapsed;
    paint(id);
    saveNow(id);
  });

  el.querySelector('.note-del').addEventListener('click', () => {
    destroy(id);
  });

  el.querySelector('.note-head').addEventListener('pointerdown', (e) => {
    onPointerDown(e, id, 'move');
  });
  el.querySelector('.note-grip').addEventListener('pointerdown', (e) => {
    onPointerDown(e, id, 'size');
  });

  // 点便签任意位置都置顶（在捕获阶段先于输入框聚焦执行）
  el.addEventListener(
    'pointerdown',
    () => bringToFront(id),
    true
  );
}

async function destroy(id) {
  const n = notes.get(id);
  if (!n) return;
  n.el.remove();
  notes.delete(id);
  await removeStored(id);
}

// ---------- 多标签页同步 ----------
// 每个新标签页都是独立的页面，各有一份 notes 内存表。
// 监听 storage 的变化，别处改了便签就跟着更新，删除了也跟着删。
// 同一条便签两边同时改时按字段合并：自己改过的字段保留，没改过的跟随对方；
// 两边都改了同一个字段，才以最后保存的为准。
const NOTE_FIELDS = ['x', 'y', 'w', 'h', 'title', 'body', 'collapsed', 'pinned', 'z', 'created'];
const sameVal = (a, b) => a === b || (Number.isNaN(a) && Number.isNaN(b));

function dropLocal(id) {
  const n = notes.get(id);
  if (!n) return;
  n.el.remove();
  notes.delete(id);
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
}

function mergeRemote(id, cur, incoming) {
  const { state, saved } = cur;
  const nextSaved = { ...saved };
  for (const k of NOTE_FIELDS) {
    const localChanged = !sameVal(state[k], saved[k]);
    const remoteChanged = !sameVal(incoming[k], saved[k]);
    if (!remoteChanged) continue;
    if (!localChanged) {
      // 只有对方改了：跟着对方变
      state[k] = incoming[k];
      nextSaved[k] = incoming[k];
    }
    // 两边都改了：保留本地的，下面再把合并后的结果写回去
  }
  cur.saved = nextSaved;
  if (Number(state.z) > zTop) zTop = Number(state.z);
  paint(id);
  const differs = NOTE_FIELDS.some((k) => !sameVal(state[k], incoming[k]));
  if (differs) saveNow(id);
}

function onStorageChanged(changes, area) {
  if (area !== 'local' || loading) return;
  for (const [key, ch] of Object.entries(changes)) {
    if (!key.startsWith(PREFIX) || key === LEGACY_KEY) continue;
    const id = key.slice(PREFIX.length);
    const cur = notes.get(id);
    if (ch.newValue === undefined) {
      dropLocal(id);
      continue;
    }
    if (!ch.newValue || typeof ch.newValue !== 'object') continue;
    const incoming = sanitize(id, ch.newValue);
    if (!cur) {
      mount(clampIntoView(incoming));
      continue;
    }
    mergeRemote(id, cur, incoming);
  }
}

// 导出备份用：内存里的状态就是最新内容（可能还有没落盘的防抖改动）
export function exportNotes() {
  return [...notes.values()].map((n) => clone(n.state));
}

// 导入备份用：清掉当前所有便签记录，再写入备份里的。调用方随后要调 reloadNotes 重画。
export async function importNotes(list) {
  // 取消还没落盘的防抖写入，免得旧内容在导入之后又写回存储
  for (const t of saveTimers.values()) clearTimeout(t);
  saveTimers.clear();
  const out = [];
  if (Array.isArray(list)) {
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      let id = typeof raw.id === 'string' && raw.id ? raw.id : uid();
      // n:note 是单便签时代的旧键，loadAll 会把它当迁移来源跳过，不能再用
      if (id === 'note') id = uid();
      out.push(sanitize(id, raw));
    }
  }
  const raw = await chrome.storage.local.get(null);
  const keys = Object.keys(raw).filter((k) => k.startsWith(PREFIX));
  if (keys.length) await chrome.storage.local.remove(keys);
  if (out.length) {
    const obj = {};
    for (const s of out) obj[PREFIX + s.id] = s;
    await chrome.storage.local.set(obj);
  }
  return out.length;
}

// ---------- 对外 ----------

export function noteCount() {
  return notes.size;
}

// 完全恢复出厂：删掉所有便签（内存 + DOM + 存储）
export async function resetNotes() {
  for (const [id, n] of [...notes]) {
    n.el.remove();
    notes.delete(id);
    clearTimeout(saveTimers.get(id));
    saveTimers.delete(id);
  }
  await chrome.storage.local.remove(LEGACY_KEY);
  const raw = await chrome.storage.local.get(null);
  const keys = Object.keys(raw).filter((k) => k.startsWith(PREFIX));
  if (keys.length) await chrome.storage.local.remove(keys);
}

async function loadAndMount() {
  const list = await loadAll();
  for (const s of list) {
    const fixed = clampIntoView(s);
    mount(fixed);
    // 夹过位置的话写回去，免得下次还按屏幕外的坐标算
    if (fixed.x !== s.x || fixed.y !== s.y || fixed.w !== s.w || fixed.h !== s.h) {
      await saveNow(fixed.id);
    }
  }
}

export async function initNotes() {
  ensureGuides();
  await loadAndMount();

  // 窗口变小后把所有便签拉回可视区
  window.addEventListener('resize', () => {
    for (const [id, n] of notes) {
      const before = n.state;
      const after = clampIntoView(n.state);
      if (after.x !== before.x || after.y !== before.y || after.w !== before.w || after.h !== before.h) {
        n.state = after;
        paint(id);
        save(id);
      }
    }
  });

  chrome.storage.onChanged.addListener(onStorageChanged);
}

// 导入备份、恢复出厂之后重新读一遍存储并重画
export async function reloadNotes() {
  loading = true;
  try {
    for (const [, n] of notes) n.el.remove();
    notes.clear();
    for (const t of saveTimers.values()) clearTimeout(t);
    saveTimers.clear();
    hideGuides();
    await loadAndMount();
  } finally {
    loading = false;
  }
}

// pos 是可选的落点（鼠标右键坐标），作为便签左上角；
// 不传时仍按原来的错开布局放。clampIntoView 会把它夹回可视区。
export async function createNote(pos) {
  const id = uid();
  const c = cfg();
  const s = blank(id);
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    s.x = Math.round(pos.x);
    s.y = Math.round(pos.y);
  } else {
    Object.assign(s, defaultPos(c.width, c.height));
  }
  const fixed = clampIntoView(s);
  mount(fixed);
  await saveNow(id);
  // 建好就聚焦正文，直接可以写
  const n = notes.get(id);
  if (n) n.el.querySelector('.note-body').focus();
  return true;
}

// 设置里改了外观参数后重画全部，不用刷新页面
export function refreshNotes() {
  for (const id of notes.keys()) paint(id);
}
