// 入口：把各模块接起来

import { store, loadState, setSetting, putSite, putSites, removeSite, putDock, putDockAll, removeDock, flushNow, isExternalChange, factoryResetStore } from './store.js';
import { uid, makeFolder } from './defaults.js';
import {
  buildIcon,
  buildFolderIcon,
  forgetUpload,
  initIcons,
  dropIconCache,
  resetIcons,
  refreshAccessState,
  onPermissionsChanged,
} from './icons.js';
import { openUrl, normalizeUrl } from './nav.js';
import { initUi, showCtxMenu, showModal, btn, fieldEl, textInput, toast, confirmDialog, isModalOpen } from './ui.js';
import { bindDrag, setDropHandler, isDragging } from './dnd.js';
import {
  initWallpaper,
  loadWallpapers,
  ensureGradientPresets,
  applyWallpaper,
  applyWallpaperLayout,
  configureRotation,
  nextWallpaperId,
  randomWallpaperId,
  hasWallpaper,
  wallpaperList,
  rememberBootColor,
  preloadWallpaper,
  saveBootTheme,
  clearBootTheme,
  resetWallpapers,
} from './wallpaper.js';
import { initSettings, toggleSettings, render as renderSettings, isSettingsOpen } from './settings.js';
import { initNotes, createNote, refreshNotes, resetNotes, reloadNotes } from './notes.js';
import { requestSuggest, cancelSuggest } from './suggest.js';
import {
  interpretQuery,
  initHistory,
  getHistory,
  rememberSearch,
  clearHistory,
  loadSearchDraft,
  saveSearchDraft,
  clearSearchDraft,
} from './quick.js';
import { idbPut, idbDelete } from './db.js';

const $ = (id) => document.getElementById(id);

const el = {
  grid: $('grid'),
  dock: $('dock'),
  search: $('search'),
  input: $('search-input'),
  engineBtn: $('engine-btn'),
  engineMenu: $('engine-menu'),
  suggestList: $('suggest-list'),
  folderPanel: $('folder-panel'),
  folderGrid: $('folder-grid'),
  folderTitle: $('folder-title'),
  instant: $('instant'),
};

let openFolderId = null;
let focusIndex = -1;
let slideTimer = 0;
// 出厂重置期间会大量写 storage，先压住 onChanged 监听，避免和重置流程打架
let suppressStorageChange = false;
// 搜索框第一次摆好位置之前不做滑动（启动阶段）
let searchPosReady = false;
// 配色选了「跟随壁纸」时，当前壁纸算出来是浅色还是深色。null 表示还没算出来
let wallLight = null;
// 「壁纸 id | 遮罩浓度」，用来避免改别的设置时也去重读一遍图片
let bootColorKey = '';
// 当前显示的即时结果（网址、算式、换算、日期）；null 表示没有
let instant = null;
// 启动时自动聚焦搜索框的那一下不弹候选词、即时结果和搜索历史
let quietFocus = false;

// ---------- 外观 ----------
// 配色：跟随系统、跟随壁纸、手动深色、手动浅色
function resolveTheme(s) {
  if (s.theme === 'light') return 'light';
  if (s.theme === 'dark') return 'dark';
  if (s.theme === 'wallpaper') return wallLight === null ? null : wallLight ? 'light' : 'dark';
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme() {
  const s = store.state.settings;
  const r = document.documentElement;
  const t = resolveTheme(s);
  // 便签的深浅只看壁纸明暗，和主题能不能算出来无关，所以放在前面，
  // 免得主题还没算出来的那一下便签配色不跟着更新
  applyNoteTone();
  // 还没算出来时保持现有的 data-theme 不动：boot.js 在第一帧之前已经按上次的结果设好了。
  // 这时也不能往 localStorage 里写，不然会把上次那个正确的结果盖掉
  if (!t) return;
  if (s.theme === 'wallpaper') saveBootTheme(t === 'light');
  else clearBootTheme();
  r.dataset.theme = t;
}

// 便签是半透明浮层，直接压在壁纸上，所以它的深浅要跟着壁纸走，不跟主题走。
// 主题是浅色但壁纸是深色时，白色半透明底会变成一块灰，深色字压上去看不清。
function applyNoteTone() {
  document.body.classList.toggle('note-on-light', wallLight === true);
}

function applySettings() {
  const s = store.state.settings;
  const r = document.documentElement;

  applyTheme();

  // 透明度拉到 0 时，边框和阴影也要一起淡出，否则看起来还是有底色
  const opacity = Math.min(1, Math.max(0, Number(s.search.opacity)));
  const fx = Math.min(1, opacity / 0.4);
  const blur = Math.min(40, Math.max(0, Number(s.search.blur) || 0));
  // 自动模式：搜索框留在页面顶部不自己定位；一旦手动设了距离就脱离文档流贴到底边
  const auto = s.search.bottomAuto !== false && !(Number(s.search.bottom) > 0);

  r.style.setProperty('--search-w', s.search.width + 'px');
  r.style.setProperty('--search-h', s.search.height + 'px');
  r.style.setProperty('--search-opacity', opacity);
  r.style.setProperty('--search-fx', fx);
  r.style.setProperty('--search-blur', blur + 'px');
  r.style.setProperty('--search-radius', s.search.radius + 'px');
  // 阴影浓度：0 到 1，0 就是完全不要阴影
  r.style.setProperty('--search-shadow', Math.min(1, Math.max(0, Number(s.search.shadow ?? 0.18))));
  // 离底边距离按视口高度的百分比存（1 表示 1vh），换显示器时相对位置不变
  r.style.setProperty('--search-bottom', auto ? 0 : Number(s.search.bottom) || 0);
  r.style.setProperty('--grid-cols', s.grid.cols);
  r.style.setProperty('--icon-size', s.grid.iconSize + 'px');
  r.style.setProperty('--grid-gap', s.grid.gap + 'px');
  r.style.setProperty('--dock-offset', Number(s.dock.offset) || 0);
  r.style.setProperty('--dock-icon', s.dock.iconSize + 'px');
  r.style.setProperty('--dock-gap', s.dock.gap + 'px');
  r.style.setProperty('--dock-pad-x', s.dock.padX + 'px');
  r.style.setProperty('--dock-pad-y', s.dock.padY + 'px');
  r.style.setProperty('--dock-opacity', s.dock.opacity);
  r.style.setProperty('--dock-anim', Math.max(0, Number(s.dock.anim) || 0) + 'ms');
  r.style.setProperty('--dock-radius', s.dock.radius + 'px');
  r.style.setProperty('--dock-shadow', Math.min(1, Math.max(0, Number(s.dock.shadow ?? 0.28))));
  r.style.setProperty('--wall-blur', s.wallpaper.blur + 'px');
  r.style.setProperty('--wall-dim', s.wallpaper.dim);
  const fit = s.wallpaper.fit === 'contain' ? 'contain' : s.wallpaper.fit === 'fill' ? '100% 100%' : 'cover';
  r.style.setProperty('--wall-fit', fit);
  r.style.setProperty('--wall-pos', s.wallpaper.position || 'center');
  r.style.setProperty('--font', s.font ? `"${s.font}", ${getComputedStyle(r).fontFamily}` : 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif');

  const minimal = !!s.minimal;
  const fixed = !auto;
  // 只有简洁 / 完整模式或摆放方式真的变了才做滑动；启动时第一次应用设置不滑，不然一打开就会看到搜索框从上滑下来
  const modeChanged = searchPosReady && (minimal !== document.body.classList.contains('minimal') || fixed !== document.body.classList.contains('search-fixed'));
  const before = modeChanged ? el.search.getBoundingClientRect() : null;

  document.body.classList.toggle('no-search', !s.search.show);
  document.body.classList.toggle('hide-labels', !s.grid.showLabels);
  document.body.classList.toggle('minimal', minimal);
  // 设了离底边距离就在简洁模式下把它贴到底边；完整模式下搜索框留在宫格上方
  document.body.classList.toggle('search-fixed', fixed);
  el.engineBtn.hidden = !s.search.showEngine;
  searchPosReady = true;
  if (before) {
    // 菜单是按引擎按钮的位置算的，搜索框一动它就悬空了，先收起来
    toggleEngineMenu(false);
    slideSearch(before);
  }

  // 右上角图标画的是「按下会变成什么」：完整模式下显示单框（会变简洁），简洁模式下显示四格（会变完整）。
  // 这里必须写明确的值：ico-full 在样式表里默认是 display:none，写空字符串等于又回到隐藏
  $('ico-minimal').style.display = s.minimal ? 'none' : 'block';
  $('ico-full').style.display = s.minimal ? 'block' : 'none';
  $('btn-minimal').title = s.minimal ? '切回完整模式' : '切到简洁模式';
  $('btn-minimal').setAttribute('aria-label', $('btn-minimal').title);

  renderEngineButton();
  updateDockVisibility();
}

// ---------- 搜索 ----------
// 切换简洁 / 完整模式时搜索框要在两个位置之间滑动：
// 先量切换前的位置，切换后量切换后的位置，用 transform 把差值补回去，再让它过渡回原位。
// 不直接过渡 bottom/position，是因为搜索框在两种模式下摆放方式不同，这两个属性没法过渡。
function slideSearch(before) {
  const box = el.search;
  // 上一次滑动还没结束的话先掐掉：getBoundingClientRect 会把 transform 也算进去，
  // 不清掉的话量到的不是切换后真正的位置，搜索框会滑到一个偏掉的地方
  clearTimeout(slideTimer);
  box.classList.remove('search-sliding');
  // 手动距离模式下搜索框靠 translateX(-50%) 居中，这个居中只在「简洁模式 + 手动距离」时才有
  // （样式表里的规则是 body.minimal.search-fixed .search）。完整模式下搜索框是靠 flex 居中的，
  // transform 是 none，这时补上 translateX(-50%) 反而会把搜索框往左推半个身位。
  const rest = document.body.classList.contains('minimal') && document.body.classList.contains('search-fixed') ? 'translateX(-50%)' : '';
  // 量切换后的位置时必须带上这个居中，否则量到的是左边缘贴在页面中线上的位置，差值会多出半个宽度
  box.style.transform = rest;
  const after = box.getBoundingClientRect();
  if (!before.width || !after.width) return;
  const dx = before.left - after.left;
  const dy = before.top - after.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  box.style.transform = `translate(${dx}px, ${dy}px) ${rest}`;
  void box.offsetWidth; // 强制重排，让位移先生效，再开始过渡
  box.classList.add('search-sliding');
  box.style.transform = rest;
  slideTimer = setTimeout(endSearchSlide, 600);
}

function endSearchSlide() {
  clearTimeout(slideTimer);
  el.search.classList.remove('search-sliding');
  el.search.style.transform = '';
}

function currentEngine() {
  const s = store.state.settings.search;
  return store.state.engines.find((e) => e.id === s.engine) || store.state.engines[0];
}

function renderEngineButton() {
  const e = currentEngine();
  el.engineBtn.textContent = e ? e.name : '搜索';
}

// ---------- 保留搜索内容 ----------
// 从搜索框跳走后，输入框里的文字留在这个标签页的会话里，回到 LiteNewTab 时恢复。
function syncSearchDraft() {
  saveSearchDraft(store.state.settings.search.keepQuery ? el.input.value : '');
}

function restoreSearchDraft() {
  if (!store.state.settings.search.keepQuery) {
    clearSearchDraft();
    return;
  }
  const kept = loadSearchDraft();
  if (!kept) return;
  el.input.value = kept;
  // 只先把即时结果算出来，不弹结果条；这样直接回车还是会按里面的内容打开网址或复制结果
  instant = interpretQuery(kept);
}

function doSearch(text) {
  const q = (typeof text === 'string' ? text : el.input.value).trim();
  const e = currentEngine();
  if (!e) return;
  closeSuggest();
  hideInstant();
  if (!q) {
    openUrl(e.url.replace('%s', ''));
    el.input.value = '';
    clearSearchDraft();
    return;
  }
  if (store.state.settings.search.history) rememberSearch(q);
  const keep = !!store.state.settings.search.keepQuery;
  if (keep) {
    // 点候选词时输入框里可能只打了半截，留下实际要搜的那句
    el.input.value = q;
    saveSearchDraft(q);
  }
  openUrl(e.url.replace('%s', encodeURIComponent(q)));
  if (!keep) {
    el.input.value = '';
    clearSearchDraft();
  }
}

// ---------- 搜索建议 ----------
let suggestItems = [];
let suggestIndex = -1;

function closeSuggest() {
  cancelSuggest();
  suggestItems = [];
  suggestIndex = -1;
  el.suggestList.hidden = true;
  el.suggestList.textContent = '';
}

// 把关键词那一段加粗，其余保持常规
function highlight(text, q) {
  const frag = document.createDocumentFragment();
  const lower = text.toLowerCase();
  const key = q.toLowerCase();
  const at = key ? lower.indexOf(key) : -1;
  if (at < 0) {
    frag.appendChild(document.createTextNode(text));
    return frag;
  }
  if (at > 0) frag.appendChild(document.createTextNode(text.slice(0, at)));
  const b = document.createElement('b');
  b.textContent = text.slice(at, at + q.length);
  frag.appendChild(b);
  if (at + q.length < text.length) frag.appendChild(document.createTextNode(text.slice(at + q.length)));
  return frag;
}

// 搜索建议和即时结果条共用同一个摆放规则：贴着搜索框下沿，下面放不下就翻到上面
function placePop(m) {
  if (m.hidden) return;
  const r = el.search.getBoundingClientRect();
  if (!r.width) return;
  const gap = 8;
  const mw = Math.max(r.width, 200);
  const mh = m.offsetHeight;
  let left = r.left;
  if (left + mw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - mw);
  const below = r.bottom + gap;
  const top = below + mh <= window.innerHeight - 8 ? below : Math.max(8, r.top - gap - mh);
  m.style.left = Math.round(left) + 'px';
  m.style.top = Math.round(top) + 'px';
  m.style.width = Math.round(mw) + 'px';
  // 最多显示到窗口底部，剩下的滚动
  m.style.maxHeight = Math.max(120, window.innerHeight - top - 16) + 'px';
}

function placeSuggestList() {
  placePop(el.suggestList);
}

function placeInstant() {
  placePop(el.instant);
}

// ---------- 即时结果（网址 / 算式 / 换算 / 日期） ----------
function hideInstant() {
  instant = null;
  el.instant.hidden = true;
  el.instant.textContent = '';
}

function showInstant(r) {
  if (instant && instant.key === r.key && !el.instant.hidden) return;
  instant = r;
  el.instant.textContent = '';
  const body = document.createElement('div');
  body.className = 'instant-body';
  const tag = document.createElement('span');
  tag.className = 'instant-tag';
  tag.textContent = r.tag;
  const text = document.createElement('span');
  text.className = 'instant-text';
  text.textContent = r.text;
  body.append(tag, text);
  const hint = document.createElement('span');
  hint.className = 'instant-hint';
  hint.textContent = r.hint;
  el.instant.append(body, hint);
  el.instant.hidden = false;
  placeInstant();
}

// 回车或点击结果条时执行：网址直接打开，其它结果复制到剪贴板
function runInstant() {
  if (!instant) return false;
  if (instant.kind === 'url') {
    const keep = !!store.state.settings.search.keepQuery;
    if (keep) {
      el.input.value = el.input.value.trim();
      saveSearchDraft(el.input.value);
    }
    openUrl(instant.url);
    if (!keep) {
      el.input.value = '';
      clearSearchDraft();
    }
    hideInstant();
    closeSuggest();
    return true;
  }
  const text = instant.copy;
  const fail = () => toast('复制失败，请手动选择结果');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('已复制结果'), fail);
  } else {
    fail();
  }
  return true;
}

// 输入内容变化时先看是不是能即时理解，看不懂再走搜索建议
function refreshSearchAssist() {
  const q = el.input.value.trim();
  if (q) {
    const r = interpretQuery(el.input.value);
    if (r) {
      closeSuggest();
      showInstant(r);
      return;
    }
  }
  hideInstant();
  updateSuggest();
}

function renderSuggest(list, q) {
  suggestItems = list;
  suggestIndex = -1;
  el.suggestList.textContent = '';

  if (!list.length) {
    el.suggestList.hidden = true;
    return;
  }

  list.forEach((text, i) => {
    const b = document.createElement('button');
    b.className = 'suggest-item';
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.dataset.index = String(i);
    b.appendChild(highlight(text, q));
    // 用 mousedown 而不是 click：click 时输入框已经失焦，会把列表关掉
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      doSearch(text);
    });
    b.addEventListener('mousemove', () => setSuggestIndex(i, false));
    el.suggestList.appendChild(b);
  });

  el.suggestList.hidden = false;
  placeSuggestList();
}

// 输入框为空且焦点在输入框里时，把最近搜索当作候选列出来
function renderHistory(list) {
  suggestItems = [...list];
  suggestIndex = -1;
  el.suggestList.textContent = '';

  const head = document.createElement('div');
  head.className = 'suggest-head';
  const label = document.createElement('span');
  label.textContent = '最近搜索';
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'suggest-clear';
  clear.textContent = '清空';
  // 和候选词一样用 mousedown，避免输入框先失焦把列表关掉
  clear.addEventListener('mousedown', (e) => e.preventDefault());
  clear.addEventListener('click', (e) => {
    e.stopPropagation();
    clearHistory();
    closeSuggest();
    el.input.focus();
  });
  head.append(label, clear);
  el.suggestList.appendChild(head);

  list.forEach((text, i) => {
    const b = document.createElement('button');
    b.className = 'suggest-item';
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.dataset.index = String(i);
    b.textContent = text;
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      doSearch(text);
    });
    b.addEventListener('mousemove', () => setSuggestIndex(i, false));
    el.suggestList.appendChild(b);
  });

  el.suggestList.hidden = false;
  placeSuggestList();
}

function setSuggestIndex(i, scroll = true) {
  if (!suggestItems.length) return;
  const n = suggestItems.length;
  suggestIndex = ((i % n) + n) % n;
  [...el.suggestList.querySelectorAll('.suggest-item')].forEach((b, k) => {
    b.classList.toggle('active', k === suggestIndex);
    if (k === suggestIndex && scroll) b.scrollIntoView({ block: 'nearest' });
  });
}

function updateSuggest() {
  const q = el.input.value.trim();
  if (!q) {
    const hist = getHistory();
    if (store.state.settings.search.history && !quietFocus && document.activeElement === el.input && hist.length) {
      renderHistory(hist);
    } else {
      closeSuggest();
    }
    return;
  }
  if (!store.state.settings.search.suggest) {
    closeSuggest();
    return;
  }
  requestSuggest(currentEngine(), q, (list) => {
    // 回调回来时输入可能已经变了，再核一次
    if (el.input.value.trim() !== q) return;
    if (document.activeElement !== el.input) return;
    if (instant) return;
    renderSuggest(list, q);
  });
}

function toggleEngineMenu(force) {
  const open = force === undefined ? el.engineMenu.hidden : force;
  if (!open) {
    el.engineMenu.hidden = true;
    return;
  }
  el.engineMenu.textContent = '';
  const cur = store.state.settings.search.engine;
  for (const e of store.state.engines) {
    const b = btn(e.name, e.id === cur ? 'active' : '');
    b.addEventListener('click', () => {
      setSetting('search.engine', e.id);
      renderEngineButton();
      toggleEngineMenu(false);
      el.input.focus();
      // 换了引擎，已经在显示的候选词要按新引擎重取
      if (!el.suggestList.hidden) updateSuggest();
    });
    el.engineMenu.appendChild(b);
  }
  el.engineMenu.hidden = false;
  placeEngineMenu();
}

// 菜单挂在 body 下面，位置得自己算：贴着引擎按钮的下沿；下面放不下就翻到按钮上面。
// 窗口尺寸变了菜单不会跟着走，所以尺寸变化时先收起来。
function placeEngineMenu() {
  if (el.engineMenu.hidden) return;
  const r = el.engineBtn.getBoundingClientRect();
  if (!r.width) return;
  const m = el.engineMenu;
  const gap = 8;
  const mw = m.offsetWidth;
  const mh = m.offsetHeight;
  let left = r.left;
  if (left + mw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - mw);
  const below = r.bottom + gap;
  const top = below + mh <= window.innerHeight - 8 ? below : Math.max(8, r.top - gap - mh);
  m.style.left = Math.round(left) + 'px';
  m.style.top = Math.round(top) + 'px';
}

// ---------- 渲染图标 ----------
// 宫格和文件夹末尾的「添加」格子。它跟普通图标长得一样，键盘也能选中、回车触发
function makeAddTile(onClick) {
  const t = document.createElement('div');
  t.className = 'tile-add';
  t.tabIndex = 0;
  t.title = '添加图标';

  const box = document.createElement('div');
  box.className = 'tile-add-box';
  box.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">' +
    '<path d="M12 5v14M5 12h14"></path></svg>';
  t.appendChild(box);

  const label = document.createElement('div');
  label.className = 'site-label';
  label.textContent = '添加图标';
  t.appendChild(label);

  t.addEventListener('click', onClick);
  t.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  });
  return t;
}

function makeTile(item, { inDock = false, inFolder = false } = {}) {
  const t = document.createElement('div');
  t.className = 'site';
  t.dataset.id = item.id;
  t.dataset.type = item.type;
  t.tabIndex = 0;
  t.title = item.type === 'folder' ? `${item.name}（${item.children.length} 个网站）` : `${item.name}\n${item.url}`;

  t.appendChild(item.type === 'folder' ? buildFolderIcon(item) : buildIcon(item));

  const label = document.createElement('div');
  label.className = 'site-label';
  label.textContent = item.name;
  t.appendChild(label);

  t.addEventListener('click', (e) => {
    if (isDragging()) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      if (item.type === 'site') openUrl(item.url);
      return;
    }
    activate(item, { inDock, inFolder });
  });

  t.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(item, { inDock, inFolder });
    }
  });

  t.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    itemMenu(e.clientX, e.clientY, item, { inDock, inFolder });
  });

  bindDrag(t, item);
  return t;
}

function activate(item, ctx) {
  if (item.type === 'folder') {
    openFolder(item.id);
    return;
  }
  openUrl(item.url);
}

function renderGrid() {
  el.grid.textContent = '';
  const sites = store.state.sites;
  if (!sites.length) {
    // 主页不放添加按钮，保持干净；想加就进设置 → 宫格，或者空白处右键
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '还没有图标。到设置 → 宫格里添加，或者在空白处右键添加。';
    el.grid.appendChild(empty);
    return;
  }
  for (const it of sites) el.grid.appendChild(makeTile(it));
  // 宫格末尾固定一个加号，点它添加图标
  el.grid.appendChild(makeAddTile(() => siteModal(null)));
  focusIndex = -1;
}

// Dock 里只有你自己添加的图标，没有加号按钮，宽度跟着图标个数走
function renderDock() {
  el.dock.textContent = '';
  for (const it of store.state.dock) el.dock.appendChild(makeTile(it, { inDock: true }));
}

// ---------- Dock 显隐 ----------
let dockVisible = false;

// 完整模式下 Dock 始终显示：宫格在，Dock 就是常驻的，
// 设置里的「显示方式」只在简洁模式生效（简洁模式没有宫格，全靠 Dock 取用）
function dockAlwaysVisible() {
  return !store.state.settings.minimal || store.state.settings.dock.mode === 'always';
}

function updateDockVisibility() {
  const mode = store.state.settings.dock.mode;
  if (dockAlwaysVisible()) dockVisible = true;
  else if (mode === 'hidden') dockVisible = false;
  document.body.classList.toggle('dock-hidden', !dockVisible);
}

function initDockHover() {
  const setFromPointer = (y) => {
    // 完整模式常驻，不需要靠鼠标位置判断
    if (dockAlwaysVisible()) return;
    const mode = store.state.settings.dock.mode;
    if (mode !== 'hover') return;
    const zone = store.state.settings.dock.triggerZone;
    const overDock = el.dock.matches(':hover');
    const visible = y >= window.innerHeight - zone || overDock;
    if (visible !== dockVisible) {
      dockVisible = visible;
      document.body.classList.toggle('dock-hidden', !visible);
    }
  };
  window.addEventListener('pointermove', (e) => setFromPointer(e.clientY), { passive: true });
  el.dock.addEventListener('pointerenter', () => setFromPointer(window.innerHeight));
  el.dock.addEventListener('pointerleave', (e) => setFromPointer(e.clientY));
}

// ---------- 文件夹 ----------
function openFolder(id) {
  const f = store.state.sites.find((s) => s.id === id && s.type === 'folder');
  if (!f) return;
  openFolderId = id;
  el.folderTitle.textContent = f.name;
  el.folderGrid.dataset.folderId = id;
  renderFolderGrid();
  el.folderPanel.hidden = false;
  // 面板在 #stage 之后出现，这里需要把焦点移进面板，否则方向键和回车仍会作用在宫格上
  const first = el.folderGrid.querySelector('.site, .tile-add');
  if (first) first.focus();
}

function closeFolder() {
  openFolderId = null;
  el.folderPanel.hidden = true;
  el.folderGrid.dataset.folderId = '';
  el.folderGrid.textContent = '';
}

function renderFolderGrid() {
  const f = store.state.sites.find((s) => s.id === openFolderId);
  if (!f) {
    closeFolder();
    return;
  }
  el.folderGrid.textContent = '';
  for (const child of f.children) {
    el.folderGrid.appendChild(makeTile(child, { inFolder: true }));
  }
  // 文件夹末尾固定一个加号，点它往这个文件夹里加图标
  el.folderGrid.appendChild(makeAddTile(() => siteModal(null, { folderId: openFolderId })));
}

// ---------- 增删改 ----------
function iconPicker(initial) {
  const state = { kind: initial?.kind || 'auto', value: initial?.value || '', file: null, previewUrl: '' };
  const seg = document.createElement('div');
  seg.className = 'seg';
  const preview = document.createElement('div');
  preview.className = 'icon-preview';

  const kinds = [
    ['auto', '自动'],
    ['upload', '上传'],
    ['letter', '首字母'],
  ];

  const refresh = () => {
    [...seg.children].forEach((b) => b.classList.toggle('on', b.dataset.kind === state.kind));
    preview.textContent = '';
    if (state.previewUrl) {
      const img = document.createElement('img');
      img.src = state.previewUrl;
      preview.appendChild(img);
    } else {
      preview.textContent = state.kind === 'letter' ? '字' : 'A';
    }
  };

  for (const [kind, label] of kinds) {
    const b = btn(label);
    b.dataset.kind = kind;
    b.addEventListener('click', () => {
      state.kind = kind;
      refresh();
    });
    seg.appendChild(b);
  }

  const uploadRow = document.createElement('div');
  uploadRow.className = 'icon-line';
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;
  const pick = btn('选择图片');
  pick.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    state.file = f;
    state.kind = 'upload';
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = URL.createObjectURL(f);
    refresh();
  });
  uploadRow.append(preview, pick, file);

  const urlRow = document.createElement('div');
  const urlInput = textInput('或者直接粘贴图片地址', state.kind === 'url' ? state.value : '');
  urlRow.appendChild(urlInput);

  refresh();

  return {
    state,
    ui: [seg, uploadRow, urlRow],
    read() {
      if (state.kind === 'upload') return state.file ? { kind: 'upload', file: state.file } : { kind: 'auto' };
      if (state.kind === 'letter') return { kind: 'letter' };
      const pasted = urlInput.value.trim();
      if (pasted) return { kind: 'url', value: pasted };
      return { kind: 'auto' };
    },
  };
}

async function persistIcon(icon, siteId) {
  if (icon.kind !== 'upload' || !icon.file) return icon.kind === 'upload' ? { kind: 'auto' } : icon;
  const key = 'i' + siteId;
  await idbPut('icons', icon.file, key);
  return { kind: 'upload', value: key };
}

function siteModal(existing, { dock = false, folderId = null } = {}) {
  showModal((box, close) => {
    const h = document.createElement('h3');
    h.textContent = existing ? '编辑图标' : '添加图标';
    box.appendChild(h);

    const name = textInput('名称，例如：GitHub', existing ? existing.name : '');
    const url = textInput('网址，例如：github.com', existing ? existing.url : '');
    const picker = iconPicker(existing?.icon);

    box.append(fieldEl('名称', name), fieldEl('网址', url));
    const iconLabel = document.createElement('div');
    iconLabel.className = 'field';
    const sp = document.createElement('span');
    sp.textContent = '图标';
    iconLabel.append(sp, ...picker.ui);
    box.appendChild(iconLabel);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancel = btn('取消');
    cancel.addEventListener('click', close);
    const save = btn('保存', 'btn primary');
    save.addEventListener('click', async () => {
      const n = name.value.trim();
      const u = normalizeUrl(url.value);
      if (!n || !u) {
        toast('名称和网址都要填');
        return;
      }
      const raw = picker.read();
      const id = existing ? existing.id : uid();
      const icon = await persistIcon(raw, id);
      if (existing && existing.icon) dropIconCache(existing);
      const item = { id, type: 'site', name: n, url: u, icon, order: existing ? existing.order : 0 };

      if (folderId) {
        const f = store.state.sites.find((s) => s.id === folderId);
        if (f) {
          if (existing) Object.assign(existing, item);
          else f.children.push(item);
          putSite(f);
        }
        renderFolderGrid();
      } else if (dock) {
        const list = store.state.dock;
        if (existing) Object.assign(existing, item);
        else list.push({ ...item, order: list.length });
        putDock(existing ? existing : list[list.length - 1]);
        renderDock();
      } else {
        const list = store.state.sites;
        if (existing) Object.assign(existing, item);
        else list.push({ ...item, order: list.length });
        putSite(existing ? existing : list[list.length - 1]);
        renderGrid();
      }
      close();
    });
    actions.append(cancel, save);
    box.appendChild(actions);
  });
}

function folderModal(existing = null) {
  showModal((box, close) => {
    const h = document.createElement('h3');
    h.textContent = existing ? '重命名文件夹' : '新建文件夹';
    box.appendChild(h);
    const name = textInput('文件夹名称', existing ? existing.name : '');
    box.appendChild(fieldEl('名称', name));
    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancel = btn('取消');
    cancel.addEventListener('click', close);
    const save = btn('保存', 'btn primary');
    save.addEventListener('click', () => {
      const n = name.value.trim();
      if (!n) {
        toast('名称不能为空');
        return;
      }
      if (existing) {
        existing.name = n;
        putSite(existing);
        if (openFolderId === existing.id) el.folderTitle.textContent = n;
      } else {
        const list = store.state.sites;
        const f = makeFolder(n);
        f.order = list.length;
        list.push(f);
        putSite(f);
      }
      renderGrid();
      close();
    });
    actions.append(cancel, save);
    box.appendChild(actions);
  });
}

function findItem(id) {
  const inGrid = store.state.sites.find((s) => s.id === id);
  if (inGrid) return { item: inGrid, where: 'grid' };
  const inDock = store.state.dock.find((d) => d.id === id);
  if (inDock) return { item: inDock, where: 'dock' };
  for (const f of store.state.sites) {
    if (f.type !== 'folder') continue;
    const c = f.children.find((x) => x.id === id);
    if (c) return { item: c, where: 'folder', folder: f };
  }
  return null;
}

function itemMenu(x, y, item, { inDock, inFolder }) {
  const items = [];
  if (item.type === 'folder') {
    items.push({ label: '打开文件夹', onClick: () => openFolder(item.id) });
    items.push({ label: '重命名', onClick: () => folderModal(item) });
    items.push({ label: '解散文件夹', onClick: () => dissolveFolder(item) });
    items.push({ label: '删除文件夹', danger: true, onClick: () => deleteFolder(item) });
  } else {
    items.push({ label: '打开', onClick: () => openUrl(item.url) });
    items.push({ label: '编辑', onClick: () => siteModal(item, { dock: inDock, folderId: inFolder ? openFolderId : null }) });
    items.push({ label: '复制网址', onClick: () => navigator.clipboard?.writeText(item.url) });
    items.push('sep');
    items.push({ label: '删除', danger: true, onClick: () => deleteItem(item, { inDock, inFolder }) });
  }
  showCtxMenu(x, y, items);
}

function backgroundMenu(x, y) {
  showCtxMenu(x, y, [
    { label: '添加图标', onClick: () => siteModal(null) },
    { label: '新建文件夹', onClick: () => folderModal(null) },
    'sep',
    { label: '新建便签', onClick: () => createNote({ x, y }) },
    'sep',
    {
      label: store.state.settings.minimal ? '切换到完整模式' : '切换到简洁模式',
      onClick: () => {
        setSetting('minimal', !store.state.settings.minimal);
        afterSettingChange();
      },
    },
    { label: '打开设置', onClick: () => toggleSettings(true) },
  ]);
}

async function deleteItem(item, { inDock, inFolder }) {
  if (!(await confirmDialog({ title: `删除「${item.name}」？`, ok: '删除', danger: true }))) return;
  if (inDock) {
    store.state.dock = store.state.dock.filter((d) => d.id !== item.id);
    reindex(store.state.dock);
    putDockAll(store.state.dock);
    removeDock(item.id);
    renderDock();
  } else if (inFolder && openFolderId) {
    const f = store.state.sites.find((s) => s.id === openFolderId);
    if (f) {
      f.children = f.children.filter((c) => c.id !== item.id);
      putSite(f);
    }
    renderFolderGrid();
    renderGrid();
  } else {
    store.state.sites = store.state.sites.filter((s) => s.id !== item.id);
    reindex(store.state.sites);
    putSites(store.state.sites);
    removeSite(item.id);
    renderGrid();
  }
  if (item.icon?.kind === 'upload' && item.icon.value) {
    forgetUpload(item.icon.value);
    idbDelete('icons', item.icon.value).catch(() => {});
  }
}

async function deleteFolder(folder) {
  if (!(await confirmDialog({ title: `删除文件夹「${folder.name}」？`, note: `里面的 ${folder.children.length} 个网站也会一起删除。`, ok: '删除', danger: true }))) return;
  store.state.sites = store.state.sites.filter((s) => s.id !== folder.id);
  reindex(store.state.sites);
  putSites(store.state.sites);
  removeSite(folder.id);
  if (openFolderId === folder.id) closeFolder();
  renderGrid();
}

function reindex(list) {
  list.forEach((it, i) => {
    it.order = i;
  });
}

// 解散文件夹：文件夹消失，里面的图标按原顺序填在它原来的位置上，一个都不丢。
// 解散后想把它们重新归到一起，再新建一个文件夹拖进去就行。
function dissolveFolder(folder) {
  const i = store.state.sites.findIndex((s) => s.id === folder.id);
  if (i < 0) return;
  const kids = folder.children || [];
  store.state.sites.splice(i, 1, ...kids);
  reindex(store.state.sites);
  putSites(store.state.sites);
  removeSite(folder.id);
  if (openFolderId === folder.id) closeFolder();
  renderGrid();
  renderDock();
  toast(kids.length ? `已解散「${folder.name}」，${kids.length} 个图标回到宫格` : `已解散「${folder.name}」`);
}

// ---------- 拖拽落点 ----------
setDropHandler(({ item, dest, intoFolderId, beforeId, folderId }) => {
  const found = findItem(item.id);
  if (!found) return;
  const moving = found.item;

  const detach = () => {
    if (found.where === 'dock') {
      store.state.dock = store.state.dock.filter((d) => d.id !== moving.id);
      removeDock(moving.id);
    } else if (found.where === 'folder') {
      found.folder.children = found.folder.children.filter((c) => c.id !== moving.id);
      putSite(found.folder);
    } else {
      store.state.sites = store.state.sites.filter((s) => s.id !== moving.id);
      removeSite(moving.id);
    }
  };

  const insertAt = (list, id) => {
    const i = id ? list.findIndex((x) => x.id === id) : -1;
    if (i < 0) list.push(moving);
    else list.splice(i, 0, moving);
  };

  if (intoFolderId) {
    const folder = store.state.sites.find((s) => s.id === intoFolderId && s.type === 'folder');
    if (!folder) return;
    if (found.where === 'folder' && found.folder.id === folder.id) return;
    if (moving.type === 'folder') {
      toast('文件夹不能放进文件夹');
      return;
    }
    detach();
    folder.children.push(moving);
    putSite(folder);
    renderGrid();
    renderDock();
    // 从一个文件夹拖进另一个文件夹时，面板里的内容也得跟着换
    if (openFolderId) renderFolderGrid();
    toast(`已放入「${folder.name}」`);
    return;
  }

  if (dest === 'dock') {
    if (moving.type === 'folder') {
      toast('Dock 里只能放网站');
      return;
    }
    detach();
    insertAt(store.state.dock, beforeId);
    reindex(store.state.dock);
    putDockAll(store.state.dock);
    renderDock();
    renderGrid();
    if (openFolderId) renderFolderGrid();
    return;
  }

  if (dest === 'folder') {
    const folder = store.state.sites.find((s) => s.id === folderId);
    if (!folder || moving.type === 'folder') return;
    detach();
    insertAt(folder.children, beforeId);
    putSite(folder);
    renderFolderGrid();
    renderGrid();
    renderDock();
    return;
  }

  // 落到主宫格
  detach();
  insertAt(store.state.sites, beforeId);
  reindex(store.state.sites);
  putSites(store.state.sites);
  renderGrid();
  renderDock();
  if (openFolderId) renderFolderGrid();
});

// ---------- 壁纸 ----------
function applyWall() {
  const s = store.state.settings.wallpaper;
  let cur = s.current;
  if (!hasWallpaper(cur)) cur = '';
  document.body.classList.toggle('no-wall-transition', !s.transition);
  applyWallpaper(cur, { instant: !s.transition });
  applyWallpaperLayout(s);
  const key = cur + '|' + s.dim;
  if (key !== bootColorKey) {
    bootColorKey = key;
    // 主色要等图片解码完才算得出来；算完后再定一次配色（applyTheme 自己会看当前是不是「跟随壁纸」）。
    // 读不出来（没有壁纸，或图片像素读不到）时按深色壁纸算
    rememberBootColor(cur, s.dim).then((light) => {
      wallLight = light === null ? false : light;
      applyTheme();
    });
  }
  configureRotation(store.state.settings, () => rotateWallpaper(0));
  return cur;
}

function rotateWallpaper(dir) {
  const s = store.state.settings.wallpaper;
  const id = dir === 0 ? randomWallpaperId(s.current) : nextWallpaperId(s.current, dir);
  if (!id) {
    toast('只有一张壁纸，先在设置里多导入几张吧');
    return;
  }
  setSetting('wallpaper.current', id);
  applyWall();
}

// ---------- 键盘 ----------
function initKeyboard() {
  document.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');

    if (e.key === 'Escape') {
      // 关闭顺序：对话框 → 文件夹面板 → 设置面板。
      // 监听挂在捕获阶段，抢在 ui.js 的 Esc 处理之前判断；否则对话框会先被关掉，
      // 这里就分不清该不该继续关下面的面板了
      if (isModalOpen()) return;
      // 焦点在便签里时 Esc 只退出编辑，不关下面的面板
      if (active && active.closest && active.closest('.note')) return;
      if (openFolderId) {
        const back = el.grid.querySelector(`.site[data-id="${openFolderId}"]`);
        closeFolder();
        if (back) back.focus();
        return;
      }
      if (isSettingsOpen()) toggleSettings(false);
      return;
    }

    if (typing || isModalOpen()) return;

    if (e.key === '/') {
      e.preventDefault();
      el.input.focus();
      return;
    }

    const root = openFolderId ? el.folderGrid : el.grid;
    const tiles = [...root.querySelectorAll('.site, .tile-add')];
    if (!tiles.length) return;

    const cols = store.state.settings.grid.cols;
    let i = tiles.indexOf(document.activeElement);
    if (e.key === 'ArrowRight') i = i < 0 ? 0 : i + 1;
    else if (e.key === 'ArrowLeft') i = i < 0 ? 0 : i - 1;
    else if (e.key === 'ArrowDown') i = i < 0 ? 0 : i + cols;
    else if (e.key === 'ArrowUp') i = i < 0 ? 0 : i - cols;
    else return;

    e.preventDefault();
    i = Math.max(0, Math.min(tiles.length - 1, i));
    focusIndex = i;
    tiles[i].focus();
  }, true);
}

// ---------- 启动 ----------
async function main() {
  initUi();
  initWallpaper();
  await Promise.all([loadState(), initIcons(), initHistory()]);
  await loadWallpapers();
  await ensureGradientPresets();

  // 默认用那张纯白壁纸，首次打开是干净的浅色页面
  ensureCurrentWallpaper();

  // 「跟随壁纸」时先把当前壁纸的明暗算出来，再应用设置：
  // 这样揭开页面时配色已经是对的，不会先按旧主题画一遍再换。
  // 便签的配色也看壁纸明暗，所以不管主题选的是什么都要算一遍
  {
    const w = store.state.settings.wallpaper;
    const cur = hasWallpaper(w.current) ? w.current : '';
    bootColorKey = cur + '|' + w.dim;
    const light = await rememberBootColor(cur, w.dim);
    wallLight = light === null ? false : light;
  }

  applySettings();
  const wallId = applyWall();
  renderGrid();
  renderDock();
  await initNotes();

  initDockHover();
  initKeyboard();
  initSettings({
    onGridChange: afterSettingChange,
    onDockChange: afterSettingChange,
    onWallChange: afterSettingChange,
    onNoteChange: refreshNotes,
    onAddSite: (kind) => (kind === 'folder' ? folderModal(null) : siteModal(null)),
    onRotateWall: (dir) => rotateWallpaper(dir),
    onReload: reloadAll,
    onFactoryReset: factoryReset,
  });

  // 右上角
  $('btn-settings').addEventListener('click', () => toggleSettings());
  $('btn-minimal').addEventListener('click', () => {
    setSetting('minimal', !store.state.settings.minimal);
    afterSettingChange();
  });

  // 搜索
  restoreSearchDraft();
  el.input.addEventListener('input', () => {
    syncSearchDraft();
    refreshSearchAssist();
  });
  el.input.addEventListener('focus', () => {
    // 启动时自动聚焦那一下不弹候选词、即时结果和历史
    if (!quietFocus) refreshSearchAssist();
  });
  // 点一下空输入框也把最近搜索亮出来（比如刚搜完、输入框已经聚焦着的情况）
  el.input.addEventListener('click', () => {
    if (instant || el.input.value.trim()) return;
    if (document.activeElement === el.input) updateSuggest();
  });
  el.input.addEventListener('keydown', (e) => {
    // 建议列表开着时，上下键在候选词之间移动，回车搜选中的那个
    if (el.suggestList.hidden === false && suggestItems.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSuggestIndex(suggestIndex < 0 ? 0 : suggestIndex + 1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSuggestIndex(suggestIndex < 0 ? suggestItems.length - 1 : suggestIndex - 1);
        return;
      }
      if (e.key === 'Enter' && suggestIndex >= 0) {
        e.preventDefault();
        doSearch(suggestItems[suggestIndex]);
        return;
      }
    }
    if (e.key === 'Enter') {
      // 即时结果优先：网址直接打开，其它结果复制；没有选中候选词时回车才走搜索
      if (instant) {
        e.preventDefault();
        runInstant();
        return;
      }
      doSearch();
      return;
    }
    if (e.key === 'Escape') {
      // 即时结果条开着时 Esc 先收起它，再按一次才处理候选词 / 失焦
      if (instant && !el.instant.hidden) {
        hideInstant();
        return;
      }
      // 建议列表开着时 Esc 先收列表，不直接失焦
      if (!el.suggestList.hidden) {
        closeSuggest();
        return;
      }
      el.input.blur();
    }
  });
  // 失焦后把建议和即时结果收起来。用 setTimeout 让候选词上的 mousedown 先跑完
  el.input.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== el.input) {
        closeSuggest();
        hideInstant();
      }
    }, 120);
  });
  // 点结果条：网址直接打开，其它结果复制（mousedown 阻止默认，免得输入框先失焦）
  el.instant.addEventListener('mousedown', (e) => e.preventDefault());
  el.instant.addEventListener('click', () => runInstant());
  $('search-go').addEventListener('click', () => doSearch());
  el.engineBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleEngineMenu();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#engine-menu') && !e.target.closest('#engine-btn')) toggleEngineMenu(false);
    if (!e.target.closest('#suggest-list') && !e.target.closest('#search')) closeSuggest();
  });
  // 窗口尺寸变了菜单和建议列表不会跟着走，直接收起来
  window.addEventListener('resize', () => {
    toggleEngineMenu(false);
    closeSuggest();
    placeInstant();
  });

  // 空白处右键
  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.site, .overlay, .settings, .topbar, .dock, .ctxmenu, .note, .instant')) return;
    backgroundMenu(e.clientX, e.clientY);
  });

  // 文件夹面板：顶部只有重命名和关闭两个图标按钮，
  // 解散和删除文件夹走文件夹图标的右键菜单（那里本来就有，避免顶部按钮堆一排）
  $('folder-close').addEventListener('click', closeFolder);
  $('folder-rename').addEventListener('click', () => {
    const f = store.state.sites.find((s) => s.id === openFolderId);
    if (f) folderModal(f);
  });
  el.folderPanel.addEventListener('click', (e) => {
    if (e.target.id === 'folder-panel') closeFolder();
  });
  el.folderGrid.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.site')) return;
    e.preventDefault();
    showCtxMenu(e.clientX, e.clientY, [{ label: '在这个文件夹里添加图标', onClick: () => siteModal(null, { folderId: openFolderId }) }]);
  });

  // 系统主题变化
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (store.state.settings.theme === 'system') applySettings();
  });

  // 其它标签页改了数据就同步过来；自己刚写入的不处理
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local') return;
    if (suppressStorageChange) return;
    if (!isExternalChange(changes)) return;
    await loadState();
    applySettings();
    // 别人把壁纸换了：主色重算后配色会跟着变
    bootColorKey = '';
    applyWall();
    renderGrid();
    renderDock();
    if (openFolderId) renderFolderGrid();
    if ($('settings').classList.contains('open')) renderSettings();
  });

  // 主机权限变化后（用户授权或撤销「读取网站」）把图标重新算一遍，设置页刷新状态
  onPermissionsChanged(async () => {
    await refreshAccessState();
    renderGrid();
    renderDock();
    if (openFolderId) renderFolderGrid();
    if ($('settings').classList.contains('open')) renderSettings();
  });

  window.addEventListener('beforeunload', () => {
    flushNow();
  });

  // 揭开之前先等壁纸图片解码完，免得揭开时图片还没画出来，又闪一下底色
  await preloadWallpaper(wallId);

  // 设置和壁纸都就绪了，内容可以画了
  document.documentElement.classList.remove('booting');

  // 新标签页打开后自动聚焦搜索框；这一下不弹候选词、即时结果和搜索历史
  setTimeout(() => {
    quietFocus = true;
    el.input.focus();
    quietFocus = false;
  }, 60);
}

function afterSettingChange() {
  applySettings();
  applyWall();
}

// 确保有一张当前壁纸。恢复默认会把 current 清空，这里重新选回纯白那张，
// 免得背景变成一片黑。首次启动和整页重载都会走到这里。
function ensureCurrentWallpaper() {
  const cur = store.state.settings.wallpaper.current;
  // current 为空，或指向一张已经被清掉的壁纸（比如历史遗留的重复白色被归一化删除），
  // 都要重新选一张有效的，优先纯白那张。
  if (cur && hasWallpaper(cur)) return;
  const white = wallpaperList().find((w) => w.id === 'preset-white') ||
    wallpaperList().find((w) => w.type === 'gradient' && w.name === '纯白');
  const first = white || wallpaperList()[0];
  if (first) setSetting('wallpaper.current', first.id);
}

// 导入备份、恢复默认、清空网站后整页重建：store.state 已经被换成新数据，
// 这里把依赖数据的视图全部重画一遍，图标不用关页面就能显示。
async function reloadAll() {
  ensureCurrentWallpaper();
  applySettings();
  bootColorKey = '';
  applyWall();
  renderGrid();
  renderDock();
  if (openFolderId) renderFolderGrid();
  await reloadNotes();
  if ($('settings').classList.contains('open')) renderSettings();
}

// 完全恢复出厂：所有本地数据清空，重建初始状态。
// 顺序有讲究：先清 IndexedDB 和便签，再清 chrome.storage；壁纸重置要拿到新的纯白 id 设成当前。
async function factoryReset() {
  suppressStorageChange = true;
  try {
    closeFolder();
    await resetNotes();
    await resetIcons();
    clearHistory();
    const whiteId = await resetWallpapers();

    await factoryResetStore();
    setSetting('wallpaper.current', whiteId);
    await flushNow();

    // boot 用的临时配色也要清掉，免得沿用上一次的主题闪一帧错的
    try {
      localStorage.removeItem('boot-color');
      localStorage.removeItem('boot-theme');
    } catch (e) {}

    // resetWallpapers 已经重新加载了内存列表；重算第一帧主色再整页重画
    bootColorKey = '';
    const light = await rememberBootColor(whiteId, store.state.settings.wallpaper.dim);
    wallLight = light === null ? true : light;
    await reloadAll();
  } finally {
    // 让这一轮 storage 事件先派发完再解除压制
    setTimeout(() => { suppressStorageChange = false; }, 0);
  }
}

main().catch((e) => {
  console.error(e);
  toast('启动失败：' + (e && e.message ? e.message : e), 6000);
});
