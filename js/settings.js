// 设置面板：外观 / 搜索框 / 宫格 / Dock / 壁纸 / 引擎 / 数据

import { store, setSetting, saveSettings, saveEngines, resetSettings, clearSites } from './store.js';
import { exportBackup, importBackup } from './backup.js';
import { DEFAULT_SETTINGS, DEFAULT_ENGINES, uid } from './defaults.js';
import { wallpaperList, wallpaperCss, addImageWallpaper, removeWallpaper, restoreGradientPresets, loadWallpapers, ensureGradientPresets } from './wallpaper.js';
import { btn, toast, confirmDialog, showModal, textInput, fieldEl } from './ui.js';
import { clearHistory, clearSearchDraft } from './quick.js';
import { hasAllSiteAccess, requestSiteAccess, revokeSiteAccess } from './icons.js';

const $ = (id) => document.getElementById(id);

let tab = 'look';
let refreshGrid = null;
let refreshDock = null;
let applyWall = null;
let refreshNotes = null;
let openAddSite = null;
let rotateWall = null;
let reloadAll = null;
let factoryReset = null;

export function initSettings({ onGridChange, onDockChange, onWallChange, onNoteChange, onAddSite, onRotateWall, onReload, onFactoryReset }) {
  refreshGrid = onGridChange;
  refreshDock = onDockChange;
  applyWall = onWallChange;
  refreshNotes = onNoteChange;
  openAddSite = onAddSite;
  rotateWall = onRotateWall;
  reloadAll = onReload;
  factoryReset = onFactoryReset;
  $('settings-close').addEventListener('click', () => toggleSettings(false));
  // 点设置面板以外的地方就收起面板。
  // 用 pointerdown 不用 click：关面板后那次 click 还会继续派发，会把底下的图标或搜索框点开。
  // 拖动滑块、选下拉框这些操作起点都在面板里，不受影响；
  // 面板上方的弹窗、右键菜单、提示条、触发区预览、文件夹面板这些浮层点了不算点外面，面板保持打开。
  document.addEventListener(
    'pointerdown',
    (e) => {
      const panel = $('settings');
      if (!panel.classList.contains('open')) return;
      if (e.target.closest('#settings, .overlay, .ctxmenu, .toast, #dock-zone, #engine-menu')) return;
      toggleSettings(false);
    },
    true
  );
  renderTabs();
}

export function toggleSettings(open) {
  const el = $('settings');
  const willOpen = open === undefined ? !el.classList.contains('open') : open;
  el.classList.toggle('open', willOpen);
  if (willOpen) render();
  else showZone(false);
}

export function isSettingsOpen() {
  return $('settings').classList.contains('open');
}

const TABS = [
  ['look', '外观'],
  ['search', '搜索框'],
  ['grid', '宫格'],
  ['note', '便签'],
  ['dock', 'Dock'],
  ['wall', '壁纸'],
  ['engine', '引擎'],
  ['data', '数据'],
];

function renderTabs() {
  const nav = $('settings-tabs');
  nav.textContent = '';
  for (const [id, label] of TABS) {
    const b = btn(label, tab === id ? 'active' : '');
    b.addEventListener('click', () => {
      if (tab === 'dock' && id !== 'dock') showZone(false);
      tab = id;
      render();
    });
    nav.appendChild(b);
  }
}

export function render() {
  renderTabs();
  const body = $('settings-body');
  body.textContent = '';
  const fn = { look, search, grid, note, dock, wall, engine, data }[tab];
  fn(body);
}

// ---------- 每页顶部的「恢复本页默认」 ----------
// 把本页涉及的设置项还原，不影响其它页，也不碰网站数据。
const PAGE_PATHS = {
  look: ['theme', 'font', 'openInNewTab', 'minimal'],
  search: ['search'],
  grid: ['grid'],
  note: ['note'],
  dock: ['dock'],
  wall: ['wallpaper'],
  engine: [],
  data: [],
};

function pageHeader(body, title) {
  const head = document.createElement('div');
  head.className = 'page-head';
  const h = document.createElement('h3');
  h.textContent = title;
  head.appendChild(h);

  // 数据页的还原动作在页面下方单独列出，这里不放按钮
  if (tab !== 'data') {
    const reset = btn('恢复本页默认');
    reset.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `把「${title}」恢复默认？`,
        note: '只改这一页的选项，其它页和网站数据都不动。',
        ok: '恢复默认',
      });
      if (!ok) return;

      if (tab === 'engine') {
        saveEngines(structuredClone(DEFAULT_ENGINES));
        const cur = store.state.settings.search.engine;
        if (!store.state.engines.some((e) => e.id === cur)) {
          setSetting('search.engine', store.state.engines[0].id);
        }
      } else {
        for (const p of PAGE_PATHS[tab] || []) {
          const def = DEFAULT_SETTINGS[p];
          if (def === undefined) continue;
          const next = structuredClone(def);
          // 壁纸页保留当前选中的那张，只还原效果参数
          if (p === 'wallpaper') next.current = store.state.settings.wallpaper.current;
          store.state.settings[p] = next;
        }
        saveSettings();
      }

      refreshGrid();
      refreshDock();
      applyWall();
      toast(`「${title}」已恢复默认`);
      render();
    });
    head.appendChild(reset);
  }

  body.appendChild(head);
}

// ---------- 行构造器 ----------
function row(label, ctl, hint) {
  const r = document.createElement('div');
  r.className = 'row';
  const left = document.createElement('div');
  const l = document.createElement('label');
  l.textContent = label;
  left.appendChild(l);
  if (hint) {
    const h = document.createElement('div');
    h.className = 'hint';
    h.textContent = hint;
    left.appendChild(h);
  }
  const right = document.createElement('div');
  right.className = 'ctl';
  right.append(ctl);
  r.append(left, right);
  return r;
}

function switchCtl(path, onChange) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'switch';
  const cur = readPath(path);
  b.classList.toggle('on', !!cur);
  b.setAttribute('aria-pressed', String(!!cur));
  b.addEventListener('click', () => {
    const next = !readPath(path);
    b.classList.toggle('on', next);
    b.setAttribute('aria-pressed', String(next));
    setSetting(path, next);
    if (onChange) onChange(next);
  });
  return b;
}

function rangeCtl(path, { min, max, step, fmt = (v) => String(v), onChange }) {
  const wrap = document.createElement('div');
  wrap.className = 'ctl';
  const i = document.createElement('input');
  i.type = 'range';
  i.min = min;
  i.max = max;
  i.step = step;
  i.value = readPath(path);
  const out = document.createElement('output');
  out.textContent = fmt(Number(i.value));
  i.addEventListener('input', () => {
    const v = Number(i.value);
    out.textContent = fmt(v);
    setSetting(path, v);
    if (onChange) onChange(v);
  });
  wrap.append(i, out);
  // 外面可以换掉读数显示（比如「离底边距离」在自动模式下要显示实测值）
  wrap.setOutput = (v) => {
    out.textContent = fmt(Number(v));
  };
  wrap.setValue = (v) => {
    i.value = String(v);
    out.textContent = fmt(Number(v));
  };
  return wrap;
}

// 读搜索框此刻实际离页面底边多远，换算成视口高度的百分比。
// 搜索框还在文档流里时才有意义。
// 这里用 offsetTop/offsetHeight 这套布局尺寸，不用 getBoundingClientRect：
// 后者会把切换模式时的滑动 transform 一起算进去，量到的是动画途中的位置。
function measureSearchBottom() {
  const box = document.getElementById('search');
  if (!box) return 0;
  const h = box.offsetHeight;
  if (!h) return 0;
  let top = 0;
  let node = box;
  while (node && node !== document.body) {
    top += node.offsetTop;
    node = node.offsetParent;
  }
  const gapPx = Math.max(0, window.innerHeight - (top + h));
  return Math.round((gapPx / window.innerHeight) * 1000) / 10;
}

function selectCtl(path, options, onChange) {
  const s = document.createElement('select');
  options.forEach(([value, label]) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    s.appendChild(o);
  });
  s.value = readPath(path);
  s.addEventListener('change', () => {
    setSetting(path, s.value);
    if (onChange) onChange(s.value);
  });
  return s;
}

function readPath(path) {
  return path.split('.').reduce((o, k) => (o ? o[k] : undefined), store.state.settings);
}

function section(body, title) {
  const h = document.createElement('div');
  h.className = 'sec-title';
  h.textContent = title;
  body.appendChild(h);
}

const px = (v) => `${Math.round(v)}px`;
const pct = (v) => `${Math.round(v * 100)}%`;
// 「离底边距离」用视口高度的百分比显示，1 位小数够用
const vhPct = (v) => `${(Math.round(Number(v) * 10) / 10).toFixed(1)}%`;

// ---------- 触发区预览 ----------
// 调滑块时在页面上画一条色带，顶边就是触发线，同时把 Dock 拉出来方便对照。
function showZone(on, pxValue) {
  const zone = $('dock-zone');
  document.body.classList.toggle('zone-preview', on);
  zone.hidden = !on;
  if (on) {
    const h = pxValue ?? store.state.settings.dock.triggerZone;
    zone.style.height = h + 'px';
    $('dock-zone-label').textContent = `鼠标进入这条线以下就弹出 Dock（${Math.round(h)}px）`;
  }
}

// ---------- 各页 ----------
function look(body) {
  pageHeader(body, '外观');

  section(body, '主题');
  body.appendChild(
    row(
      '配色',
      selectCtl(
        'theme',
        [
          ['system', '跟随系统'],
          ['wallpaper', '跟随壁纸'],
          ['dark', '深色'],
          ['light', '浅色'],
        ],
        () => refreshGrid()
      ),
      '跟随壁纸：按当前壁纸的明暗自动选深色或浅色，壁纸上叠的那层遮罩也算在内'
    )
  );

  const font = document.createElement('input');
  font.type = 'text';
  font.placeholder = '例如：Microsoft YaHei';
  font.value = store.state.settings.font || '';
  font.addEventListener('change', () => {
    setSetting('font', font.value.trim());
    refreshGrid();
  });
  body.appendChild(row('自定义字体', font, '填电脑上已装的字体名，留空则用系统默认'));

  section(body, '主页');
  body.appendChild(row('简洁模式', switchCtl('minimal', () => refreshGrid()), '隐藏宫格图标，只留搜索框；右上角也能快速切换'));
  body.appendChild(row('链接在新标签页打开', switchCtl('openInNewTab')));
}

function search(body) {
  pageHeader(body, '搜索框');

  section(body, '显示');
  body.appendChild(row('显示搜索框', switchCtl('search.show', () => refreshGrid())));
  body.appendChild(row('显示引擎按钮', switchCtl('search.showEngine', () => refreshGrid())));
  body.appendChild(
    row(
      '保留搜索内容',
      switchCtl('search.keepQuery', (on) => {
        if (!on) clearSearchDraft();
      }),
      '从搜索框搜索或打开网址后，回到这个新标签页时输入框里还留着刚才的内容；关掉则跳转后清空'
    )
  );
  body.appendChild(
    row(
      '搜索建议',
      switchCtl('search.suggest'),
      '边打字边向当前引擎要候选词，显示在搜索框下面。上下键选择、回车搜索。' +
        'Google 和 DuckDuckGo 的建议接口在部分网络下连不上，这时不会显示候选词，也不影响正常搜索'
    )
  );
  body.appendChild(
    row(
      '搜索历史',
      switchCtl('search.history'),
      '记下搜过的关键词，输入框为空时显示最近几条。只存在这台电脑上，关掉后不再记录也不再显示'
    )
  );
  const clearHist = btn('清空搜索历史');
  clearHist.addEventListener('click', () => {
    clearHistory();
    toast('搜索历史已清空');
  });
  body.appendChild(row('清空历史', clearHist, '只清空搜索记录，不影响网站和设置'));

  section(body, '尺寸与外观');
  body.appendChild(row('宽度', rangeCtl('search.width', { min: 320, max: 1100, step: 10, fmt: px, onChange: () => refreshGrid() })));
  body.appendChild(row('高度', rangeCtl('search.height', { min: 34, max: 72, step: 1, fmt: px, onChange: () => refreshGrid() })));
  body.appendChild(row('透明度', rangeCtl('search.opacity', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshGrid() }), '只管底色的深浅。拉到 0 就是完全透明，边框和阴影也会一起淡出'));
  body.appendChild(row('圆角', rangeCtl('search.radius', { min: 0, max: 36, step: 1, fmt: px, onChange: () => refreshGrid() })));
  body.appendChild(
    row(
      '阴影',
      rangeCtl('search.shadow', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshGrid() }),
      '搜索框下面那圈投影的浓度。拉到 0 就没有阴影，壁纸干净的时候更清爽'
    )
  );
  body.appendChild(
    row(
      '背景模糊',
      rangeCtl('search.blur', { min: 0, max: 30, step: 1, fmt: (v) => (v ? px(v) : '关'), onChange: () => refreshGrid() }),
      '默认关闭。开了会把壁纸糊成一片白，透明度低的时候看起来跟不透明一样，所以单独给一个开关'
    )
  );

  section(body, '位置');
  const isAuto = store.state.settings.search.bottomAuto !== false && !(Number(store.state.settings.search.bottom) > 0);
  const bottomCtl = rangeCtl('search.bottom', {
    min: 0,
    max: 90,
    step: 0.5,
    fmt: vhPct,
    onChange: () => {
      // 拖过滑块就算改成手动定位
      if (store.state.settings.search.bottomAuto !== false) setSetting('search.bottomAuto', false);
      refreshGrid();
    },
  });
  const modeCtl = document.createElement('div');
  modeCtl.className = 'ctl';
  modeCtl.appendChild(bottomCtl);
  const autoBtn = btn('自动', isAuto ? 'btn primary' : 'btn');
  // 自动模式下把滑块和读数换成实测值
  const syncLabel = () => bottomCtl.setValue(measureSearchBottom());
  autoBtn.addEventListener('click', () => {
    setSetting('search.bottom', 0);
    setSetting('search.bottomAuto', true);
    refreshGrid();
    autoBtn.classList.add('primary');
    // 切回自动会让搜索框滑回原位，滑动期间不能量（量到的是动画途中的位置）。
    // measureSearchBottom 用的是布局尺寸，不受 transform 影响，下一帧就能给出正确值；
    // 滑动结束后再校一次，防止这一帧布局还没落定。
    requestAnimationFrame(syncLabel);
    clearTimeout(autoBtn._syncTimer);
    autoBtn._syncTimer = setTimeout(syncLabel, 700);
  });
  modeCtl.appendChild(autoBtn);
  body.appendChild(
    row(
      '离底边距离',
      modeCtl,
      '自动：搜索框留在页面顶部，读数是它此刻实际离底边多远。拖滑块改成手动后，简洁模式下搜索框贴到离底边这个距离；完整模式下搜索框留在宫格上方，这个距离不起作用。数值是屏幕高度的百分比，换显示器不会跑偏'
    )
  );
  if (isAuto) {
    // 自动模式下把读数换成实测值；面板刚画出来时布局还没稳定，下一帧再量一次
    requestAnimationFrame(syncLabel);
  }
}

function grid(body) {
  pageHeader(body, '宫格');

  section(body, '网站');
  const addSite = btn('添加图标', 'btn primary');
  addSite.addEventListener('click', () => openAddSite && openAddSite());
  const addFolder = btn('新建文件夹');
  addFolder.addEventListener('click', () => openAddSite && openAddSite('folder'));
  const siteCtl = document.createElement('div');
  siteCtl.className = 'ctl';
  siteCtl.append(addSite, addFolder);
  body.appendChild(row('添加', siteCtl, '也可以在主页空白处右键添加'));

  section(body, '网站图标');
  const accessCtl = document.createElement('div');
  accessCtl.className = 'ctl';
  const accessBtn = btn('读取网站图标');
  const revokeBtn = btn('撤销读取权限');
  revokeBtn.hidden = true;
  const accessHint = document.createElement('div');
  accessHint.className = 'hint';
  accessHint.style.padding = '0 0 8px';
  let granted = false;
  const syncAccess = async () => {
    granted = await hasAllSiteAccess();
    accessBtn.hidden = granted;
    revokeBtn.hidden = !granted;
    accessHint.textContent = granted
      ? '已允许读取你添加的网站，自动图标会读取网页里声明的图标。可在本行撤销。'
      : '默认只使用内置图标和第三方图标服务。允许后会读取你添加的网站页面，用于获取它声明的图标，不上传数据。';
  };
  accessBtn.addEventListener('click', async () => {
    const ok = await requestSiteAccess();
    if (!ok) {
      toast('没有授予读取网站的权限，图标会继续使用内置和第三方来源');
    }
    await syncAccess();
  });
  revokeBtn.addEventListener('click', async () => {
    await revokeSiteAccess();
    await syncAccess();
  });
  accessCtl.append(accessBtn, revokeBtn);
  body.appendChild(row('读取网页声明的图标', accessCtl));
  body.appendChild(accessHint);
  syncAccess();

  section(body, '布局');
  body.appendChild(row('每行列数', rangeCtl('grid.cols', { min: 4, max: 14, step: 1, fmt: (v) => `${v} 列`, onChange: () => refreshGrid() })));
  body.appendChild(row('图标大小', rangeCtl('grid.iconSize', { min: 40, max: 112, step: 2, fmt: px, onChange: () => refreshGrid() })));
  body.appendChild(row('图标间距', rangeCtl('grid.gap', { min: 4, max: 48, step: 1, fmt: px, onChange: () => refreshGrid() })));
  body.appendChild(row('显示图标文字', switchCtl('grid.showLabels', () => refreshGrid())));
}

function note(body) {
  pageHeader(body, '便签');

  const note = store.state.settings.note || {};

  section(body, '默认大小');
  body.appendChild(
    row(
      '宽度',
      rangeCtl('note.width', { min: 200, max: 700, step: 10, fmt: px, onChange: () => refreshNotes() }),
      '新建便签时的大小。已经拖过大小的话，以你拖的为准'
    )
  );
  body.appendChild(row('高度', rangeCtl('note.height', { min: 140, max: 800, step: 10, fmt: px, onChange: () => refreshNotes() })));

  section(body, '外观');
  body.appendChild(
    row(
      '透明度',
      rangeCtl('note.opacity', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshNotes() }),
      '便签底色的深浅。拉到 0 就只剩模糊和描边，壁纸完全透上来'
    )
  );
  body.appendChild(
    row(
      '背景模糊',
      rangeCtl('note.blur', { min: 0, max: 60, step: 1, fmt: (v) => (v ? px(v) : '关'), onChange: () => refreshNotes() }),
      '把便签背后的壁纸糊开，字更清楚。关掉就是纯透明'
    )
  );
  body.appendChild(row('圆角', rangeCtl('note.radius', { min: 0, max: 40, step: 1, fmt: px, onChange: () => refreshNotes() })));
  body.appendChild(
    row(
      '阴影',
      rangeCtl('note.shadow', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshNotes() }),
      '便签下面那圈投影的浓度。便签叠在一起时调低一点，层次更干净'
    )
  );

  section(body, '说明');
  const tip = document.createElement('div');
  tip.className = 'hint';
  tip.style.padding = '4px 0 0';
  tip.textContent =
    '在主页空白处右键选「新建便签」。拖动标题栏换位置，拖右下角改大小，右上角两个按钮分别是收起和删除。' +
    '便签内容只存在这台电脑上。';
  body.appendChild(tip);
}

function dock(body) {
  pageHeader(body, 'Dock');

  section(body, '显示方式');
  body.appendChild(
    row('显示方式', selectCtl('dock.mode', [['always', '始终显示'], ['hover', '鼠标靠近显示'], ['hidden', '隐藏']], () => refreshDock()), '鼠标靠近显示：鼠标进入底部触发区就弹出，不用碰到 Dock')
  );
  body.appendChild(
    row(
      '触发区高度',
      rangeCtl('dock.triggerZone', {
        min: 40,
        max: 500,
        step: 5,
        fmt: px,
        onChange: (v) => {
          refreshDock();
          showZone(true, v);
        },
      }),
      '调的时候页面上会画出这条范围'
    )
  );
  const zoneBtn = btn('显示触发区');
  zoneBtn.addEventListener('click', () => {
    const on = $('dock-zone').hidden;
    showZone(on);
    zoneBtn.textContent = on ? '隐藏触发区' : '显示触发区';
  });
  body.appendChild(row('在页面上标出范围', zoneBtn));

  section(body, '外观');
  body.appendChild(row('透明度', rangeCtl('dock.opacity', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshDock() })));
  body.appendChild(row('圆角', rangeCtl('dock.radius', { min: 0, max: 60, step: 1, fmt: px, onChange: () => refreshDock() })));
  body.appendChild(
    row(
      '阴影',
      rangeCtl('dock.shadow', { min: 0, max: 1, step: 0.01, fmt: pct, onChange: () => refreshDock() }),
      'Dock 下面那圈投影的浓度'
    )
  );
  body.appendChild(
    row(
      '动画速度',
      rangeCtl('dock.anim', { min: 0, max: 1200, step: 20, fmt: (v) => (v ? `${v} 毫秒` : '关'), onChange: () => refreshDock() }),
      '弹出和收起用同一个时长，数值越大越慢，0 表示不做动画直接出现'
    )
  );

  section(body, '尺寸与位置');
  body.appendChild(row('离底边距离', rangeCtl('dock.offset', { min: 0, max: 12, step: 0.5, fmt: vhPct, onChange: () => refreshDock() })));
  body.appendChild(row('图标大小', rangeCtl('dock.iconSize', { min: 36, max: 96, step: 2, fmt: px, onChange: () => refreshDock() })));
  body.appendChild(row('图标间距', rangeCtl('dock.gap', { min: 2, max: 28, step: 1, fmt: px, onChange: () => refreshDock() })));
  body.appendChild(row('左右内边距', rangeCtl('dock.padX', { min: 4, max: 40, step: 1, fmt: px, onChange: () => refreshDock() })));
  body.appendChild(row('上下内边距', rangeCtl('dock.padY', { min: 4, max: 30, step: 1, fmt: px, onChange: () => refreshDock() })));

  const note = document.createElement('div');
  note.className = 'hint';
  note.style.padding = '10px 0 0';
  note.textContent = 'Dock 的宽度会跟着图标个数自动伸缩，目前有 ' + store.state.dock.length + ' 个图标。里面只放你自己添加的网站。';
  body.appendChild(note);
}

function wall(body) {
  pageHeader(body, '壁纸');
  const s = store.state.settings.wallpaper;

  section(body, '当前壁纸');
  const up = document.createElement('input');
  up.type = 'file';
  up.accept = 'image/*';
  up.hidden = true;
  up.addEventListener('change', async () => {
    const file = up.files && up.files[0];
    up.value = '';
    if (!file) return;
    try {
      const w = await addImageWallpaper(file);
      setSetting('wallpaper.current', w.id);
      applyWall();
      toast('已添加并设为当前壁纸');
      render();
    } catch (e) {
      console.error(e);
      toast('添加失败，可能是图片太大');
    }
  });
  const upBtn = btn('导入本地图片', 'btn primary');
  upBtn.addEventListener('click', () => up.click());
  const nextBtn = btn('换一张');
  nextBtn.addEventListener('click', () => {
    if (rotateWall) rotateWall(1);
    render();
  });
  const ctl = document.createElement('div');
  ctl.className = 'ctl';
  ctl.append(upBtn, nextBtn, up);
  body.appendChild(row('添加与切换', ctl, '图片只存在这台电脑上，会随备份压缩包一起导出'));

  const list = wallpaperList();
  const gridEl = document.createElement('div');
  gridEl.className = 'wall-list';
  if (!list.length) {
    const p = document.createElement('div');
    p.className = 'hint';
    p.textContent = '还没有壁纸，先导入一张。';
    gridEl.appendChild(p);
  }
  for (const w of list) {
    const item = document.createElement('div');
    item.className = 'wall-item' + (w.id === s.current ? ' active' : '');
    item.style.backgroundImage = wallpaperCss(w.id);
    item.title = w.name || '';
    item.addEventListener('click', () => {
      setSetting('wallpaper.current', w.id);
      applyWall();
      render();
    });
    const del = btn('×', 'del');
    del.title = '删除这张';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await removeWallpaper(w.id);
      if (s.current === w.id) {
        setSetting('wallpaper.current', wallpaperList()[0]?.id || '');
        applyWall();
      }
      render();
    });
    item.appendChild(del);
    gridEl.appendChild(item);
  }
  body.appendChild(gridEl);

  section(body, '效果');
  body.appendChild(
    row(
      '填充方式',
      selectCtl(
        'wallpaper.fit',
        [
          ['cover', '铺满（可能裁掉边缘）'],
          ['contain', '完整显示（留边）'],
          ['fill', '拉伸铺满（会变形）'],
        ],
        () => applyWall()
      ),
      '图片被裁掉上下或左右时，换成「完整显示」就能看到全部内容'
    )
  );
  body.appendChild(
    row(
      '对齐位置',
      selectCtl(
        'wallpaper.position',
        [
          ['center', '居中'],
          ['top', '靠上'],
          ['bottom', '靠下'],
          ['left', '靠左'],
          ['right', '靠右'],
        ],
        () => applyWall()
      ),
      '裁掉一部分时，用它决定保留哪一边'
    )
  );
  body.appendChild(row('模糊', rangeCtl('wallpaper.blur', { min: 0, max: 40, step: 1, fmt: px, onChange: () => applyWall() })));
  body.appendChild(row('遮罩压暗', rangeCtl('wallpaper.dim', { min: 0, max: 0.8, step: 0.01, fmt: pct, onChange: () => applyWall() })));
  body.appendChild(row('切换动画', switchCtl('wallpaper.transition', () => applyWall())));

  section(body, '随机轮播');
  body.appendChild(row('开启轮播', switchCtl('wallpaper.random', () => applyWall())));
  body.appendChild(
    row('间隔', rangeCtl('wallpaper.interval', { min: 1, max: 240, step: 1, fmt: (v) => `${v} 分钟`, onChange: () => applyWall() }), '至少 2 张壁纸才会轮播')
  );

  section(body, '预设');
  const hasGradient = list.some((w) => w.type === 'gradient');
  const restore = btn(hasGradient ? '补回缺失的渐变' : '加回渐变壁纸');
  restore.addEventListener('click', async () => {
    const n = await restoreGradientPresets();
    toast(n ? `已加回 ${n} 张渐变壁纸` : '渐变壁纸都在，没有缺');
    render();
  });
  body.appendChild(row('渐变壁纸', restore, '删掉的渐变不会自己回来，想用时点这个按钮'));
}

function engine(body) {
  pageHeader(body, '引擎');
  const engines = store.state.engines;
  const cur = store.state.settings.search.engine;

  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.style.padding = '0 0 8px';
  hint.textContent = '顺序就是搜索框里下拉菜单的顺序，搜索框上显示的引擎按钮也跟着变。';
  body.appendChild(hint);

  engines.forEach((e, i) => {
    const r = document.createElement('div');
    r.className = 'engine-row';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = e.name;
    r.appendChild(name);
    if (e.id === cur) {
      const c = document.createElement('span');
      c.className = 'cur';
      c.textContent = '当前';
      r.appendChild(c);
    }

    // 上下移动
    const up = btn('↑', 'btn mini');
    up.title = '上移';
    up.disabled = i === 0;
    up.addEventListener('click', () => moveEngine(i, -1));
    const down = btn('↓', 'btn mini');
    down.title = '下移';
    down.disabled = i === engines.length - 1;
    down.addEventListener('click', () => moveEngine(i, 1));

    const use = btn('设为当前');
    use.addEventListener('click', () => {
      setSetting('search.engine', e.id);
      refreshGrid();
      render();
    });
    const edit = btn('编辑');
    edit.addEventListener('click', () => engineModal(e));
    const del = btn('删除', 'btn danger');
    del.addEventListener('click', async () => {
      if (engines.length <= 1) {
        toast('至少保留一个搜索引擎');
        return;
      }
      const next = engines.filter((x) => x.id !== e.id);
      saveEngines(next);
      if (cur === e.id) setSetting('search.engine', next[0].id);
      refreshGrid();
      render();
    });
    r.append(up, down, use, edit, del);
    body.appendChild(r);
  });

  const add = btn('添加搜索引擎', 'btn primary');
  add.addEventListener('click', () => engineModal(null));
  const stack = document.createElement('div');
  stack.className = 'stack';
  stack.appendChild(add);
  body.appendChild(stack);
}

// 交换相邻两个引擎的顺序
function moveEngine(index, dir) {
  const list = [...store.state.engines];
  const target = index + dir;
  if (target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target], list[index]];
  saveEngines(list);
  refreshGrid();
  render();
}

function engineModal(existing) {
  showModal((box, close) => {
    const h = document.createElement('h3');
    h.textContent = existing ? '编辑搜索引擎' : '添加搜索引擎';
    box.appendChild(h);

    const name = textInput('名称，例如：搜狗', existing ? existing.name : '');
    const url = textInput('搜索地址，用 %s 代表关键词', existing ? existing.url : '');
    const sug = textInput(
      '选填。建议接口地址，用 %s 代表关键词',
      existing && existing.suggest ? existing.suggest.url : ''
    );
    box.append(
      fieldEl('名称', name),
      fieldEl('搜索地址', url),
      fieldEl('建议接口（选填）', sug)
    );
    const tip = document.createElement('p');
    tip.className = 'modal-note';
    tip.textContent =
      '建议接口留空就没有候选词。常见格式：Bing 用 api.bing.com/qsonhs.aspx?type=cb&q=%s，' +
      '百度用 www.baidu.com/sugrec?prod=pc&wd=%s。';
    box.appendChild(tip);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancel = btn('取消');
    cancel.addEventListener('click', close);
    const save = btn('保存', 'btn primary');
    save.addEventListener('click', () => {
      const n = name.value.trim();
      const u = url.value.trim();
      if (!n || !u.includes('%s')) {
        toast('地址里需要包含 %s 作为关键词位置');
        return;
      }
      const s = sug.value.trim();
      // 建议接口地址里也必须带 %s，不然拼不出请求
      const suggest = s && s.includes('%s')
        ? { url: s, parse: existing && existing.suggest ? existing.suggest.parse || 'osjson' : 'osjson' }
        : null;
      const list = [...store.state.engines];
      if (existing) {
        const i = list.findIndex((x) => x.id === existing.id);
        list[i] = { ...existing, name: n, url: u, suggest };
      } else {
        list.push({ id: uid(), name: n, url: u, suggest });
      }
      // 自定义引擎的建议接口可能不在默认主机权限里，保存时向用户申请对应域名的权限。
      // 搜索本身是直接打开网页，不需要扩展的权限；只有建议接口是扩展自己去请求的
      const origins = [];
      if (suggest) {
        try {
          const p = new URL(suggest.url.replace('%s', 'x'));
          if (p.protocol === 'http:' || p.protocol === 'https:') origins.push(`${p.protocol}//${p.hostname}/*`);
        } catch {}
      }
      (async () => {
        if (origins.length && typeof chrome.permissions?.request === 'function') {
          try {
            const ok = await chrome.permissions.request({ origins: [...new Set(origins)] });
            if (!ok) toast('没有授予建议接口权限，输入时不会显示候选词');
          } catch {}
        }
        saveEngines(list);
        refreshGrid();
        close();
        render();
      })();
    });
    actions.append(cancel, save);
    box.appendChild(actions);
  });
}

function data(body) {
  pageHeader(body, '数据');

  section(body, '备份与恢复');
  const note = document.createElement('div');
  note.className = 'hint';
  note.textContent = '导出的是一个压缩包，包含设置、网站、Dock、引擎、便签和全部壁纸图片。换机器时导入这一个文件就能完整恢复，不用分两次操作。';
  body.appendChild(note);
  const exportBtn = btn('导出备份压缩包', 'btn primary');
  exportBtn.addEventListener('click', async () => {
    try {
      await exportBackup();
      toast('已导出备份压缩包');
    } catch (e) {
      console.error(e);
      toast('导出失败：' + (e && e.message ? e.message : '未知错误'));
    }
  });
  const importBtn = btn('从备份压缩包导入');
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.zip,application/zip';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    try {
      if (!(await confirmDialog({ title: '从备份导入？', note: '当前的设置、网站、Dock、便签和壁纸会被备份里的内容覆盖（旧备份里没有便签时保留现有便签）。', ok: '导入' }))) return;
      await importBackup(f);
      await loadWallpapers();
      // 旧备份里的白色是随机 id，导入后归一化掉重复的，避免下次启动又冒出多余白色
      await ensureGradientPresets();
      // 图标、网站、便签都是 DOM 内容，必须整页重画才会立即显示；
      // 只调 applySettings 只更新了 CSS 变量，图标不会变。
      if (reloadAll) await reloadAll();
      else { refreshGrid(); refreshDock(); applyWall(); }
      toast('导入完成');
      render();
    } catch (e) {
      console.error(e);
      toast('导入失败：' + (e && e.message ? e.message : '文件格式不对'));
    }
  });
  importBtn.addEventListener('click', () => file.click());
  const backup = document.createElement('div');
  backup.className = 'stack';
  backup.append(exportBtn, importBtn, file);
  body.appendChild(backup);

  section(body, '重置');
  const resetBtn = btn('恢复全部默认设置');
  resetBtn.addEventListener('click', async () => {
    if (!(await confirmDialog({
      title: '完全恢复出厂设置？',
      note: '这会清空所有设置、网站、Dock、便签和壁纸，恢复到刚装好的状态。当前数据会全部丢失，建议先导出备份。',
      ok: '恢复出厂',
      danger: true,
    }))) return;
    try {
      if (factoryReset) {
        await factoryReset();
      } else {
        resetSettings();
        if (reloadAll) await reloadAll();
        else { refreshGrid(); refreshDock(); applyWall(); }
      }
      toast('已恢复出厂设置');
      render();
    } catch (e) {
      console.error(e);
      toast('恢复失败：' + (e && e.message ? e.message : '未知错误'));
    }
  });
  const clearBtn = btn('清空全部网站', 'btn danger');
  clearBtn.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: '清空全部网站？', note: '宫格和 Dock 里的网站都会被删除，建议先导出备份。', ok: '清空', danger: true }))) return;
    await clearSites();
    if (reloadAll) await reloadAll();
    else { refreshGrid(); refreshDock(); }
    toast('已清空');
    render();
  });
  const reset = document.createElement('div');
  reset.className = 'stack';
  reset.append(resetBtn, clearBtn);
  body.appendChild(reset);
}
