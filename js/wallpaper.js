// 壁纸：图片存在本机 IndexedDB，随备份压缩包导出；支持渐变预设、模糊、遮罩、随机轮播

import { idbGetAll, idbPut, idbDelete, idbClear } from './db.js';
import { GRADIENTS } from './defaults.js';

let list = [];
const urls = new Map();
let front = null;
let back = null;
let rotateTimer = null;

export function initWallpaper() {
  front = document.getElementById('wallA');
  back = document.getElementById('wallB');
}

export async function loadWallpapers() {
  let all = [];
  try {
    all = (await idbGetAll('wallpapers')) || [];
  } catch (e) {
    console.warn('[lite-newtab] 读取壁纸失败', e);
  }
  list = all.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  for (const w of list) {
    if (w.type === 'image' && w.blob && !urls.has(w.id)) urls.set(w.id, URL.createObjectURL(w.blob));
  }
  return list;
}

export function wallpaperList() {
  return list;
}

export function hasWallpaper(id) {
  return list.some((w) => w.id === id);
}

function cssValue(w) {
  return w.type === 'image' ? `url("${urls.get(w.id) || ''}")` : w.value;
}

// 给设置面板缩略图用，复用同一个 object URL，避免重复创建
export function wallpaperCss(id) {
  const w = list.find((x) => x.id === id);
  return w ? cssValue(w) : '';
}

export function applyWallpaper(id, { instant = false } = {}) {
  const w = list.find((x) => x.id === id) || null;
  if (!w) {
    front.style.backgroundImage = '';
    back.style.backgroundImage = '';
    front.style.opacity = 1;
    back.style.opacity = 0;
    return null;
  }
  const val = cssValue(w);
  if (front.style.backgroundImage === val) return w;

  if (instant) {
    front.style.backgroundImage = val;
    front.style.opacity = 1;
    back.style.opacity = 0;
    return w;
  }

  back.style.backgroundImage = val;
  back.style.opacity = 1;
  front.style.opacity = 0;
  [front, back] = [back, front];
  return w;
}

// ---------- 第一帧的底色和配色 ----------
// 新标签页打开时，页面内容要等设置和壁纸都读出来才画。这期间露出来的底色取壁纸的主色，
// 不然会先黑一下，浅色主题下还会先白一下。boot.js 赶在第一帧之前把它从 localStorage 同步读走；
// 用 localStorage 是因为它能同步读，chrome.storage 只能异步读，等它返回第一帧已经画完了。
//
// 同一个 localStorage 里还存了「跟随壁纸」算出来的主题（boot-theme），
// 这样第一帧之前 boot.js 就能把 data-theme 设好，换了明暗差别大的壁纸也不会先闪一帧错的配色。
const BOOT_KEY = 'boot-color';
const BOOT_THEME_KEY = 'boot-theme';

// 相对亮度超过这个值就算浅色壁纸，用浅色面板；否则用深色面板。
// 0.3 大致是「白字和黑字谁更清楚」的分界再往亮的一侧偏一点，
// 偏一点是因为深色面板压在中等亮度的壁纸上本来就看得清，不必太早换成浅色。
const LIGHT_AT = 0.3;

// 相对亮度（WCAG 的算法）：0 是纯黑，1 是纯白。
// 读不到颜色（没有壁纸，或者图片像素读不出来）时返回 null，表示「不知道」，由调用方决定怎么办
export function isLightRgb(rgb) {
  if (!rgb) return null;
  const lin = rgb.map((v) => {
    const c = Math.max(0, Math.min(255, v)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > LIGHT_AT;
}

// 配色选了「跟随壁纸」时，把算出来的主题存给 boot.js；选别的配色就清掉，
// 免得模块脚本没跑起来时沿用上一次的主题
export function saveBootTheme(light) {
  try {
    localStorage.setItem(BOOT_THEME_KEY, light ? 'light' : 'dark');
  } catch (e) {
    // 存不了就算了，第一帧用样式表里的默认深色
  }
}

export function clearBootTheme() {
  try {
    localStorage.removeItem(BOOT_THEME_KEY);
  } catch (e) {
    // 同上
  }
}

function toHex(rgb) {
  return (
    '#' +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

// 认得 #rgb、#rrggbb、rgb(r, g, b)、rgba(r, g, b, a)，其它写法（颜色名等）返回 null
function parseColor(str) {
  const s = str.trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.slice(0, 3).replace(/./g, (c) => c + c);
    if (h.length < 6) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) return p.slice(0, 3);
  }
  return null;
}

// 渐变壁纸没有图片能量，取它用到的颜色算平均
function gradientRgb(value) {
  const found = (String(value).match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) || []).map(parseColor).filter(Boolean);
  if (!found.length) return null;
  const sum = found.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]);
  return sum.map((v) => v / found.length);
}

function saveBootColor(rgb) {
  const css = rgb ? toHex(rgb) : '';
  try {
    if (css) localStorage.setItem(BOOT_KEY, css);
    else localStorage.removeItem(BOOT_KEY);
  } catch (e) {
    // 存不了就算了，页面退回默认深色
  }
  // 页面上也同步更新：图片没铺满（contain）时露出的边角用的是同一个颜色
  const root = document.documentElement;
  if (css) root.style.setProperty('--boot-color', css);
  else root.style.removeProperty('--boot-color');
}

// 取当前壁纸的主色：图片用 16×16 画布算平均色，渐变取它用到的颜色算平均，没有壁纸时是 null。
// dim 是壁纸上那层黑色遮罩的浓度，算进去结果才和揭开后的画面接得上。
function averageRgb(id, dim = 0) {
  const w = list.find((x) => x.id === id) || null;
  if (!w) return Promise.resolve(null);

  const k = 1 - Math.min(1, Math.max(0, Number(dim) || 0));

  if (w.type !== 'image') {
    const rgb = gradientRgb(w.value);
    return Promise.resolve(rgb ? rgb.map((v) => v * k) : null);
  }

  const url = urls.get(w.id);
  if (!url) return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const n = 16;
        const cv = document.createElement('canvas');
        cv.width = cv.height = n;
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, n, n);
        const d = g.getImageData(0, 0, n, n).data;
        const sum = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) {
          sum[0] += d[i];
          sum[1] += d[i + 1];
          sum[2] += d[i + 2];
        }
        const cnt = d.length / 4;
        resolve(sum.map((v) => (v / cnt) * k));
      } catch (e) {
        // 读不到像素
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = url;
  });
}

// 记下当前壁纸的主色，下次打开新标签页时当第一帧的底色。
// 返回该壁纸是不是浅色的（true / false）；null 表示读不出来（没有壁纸，或者图片像素读不到），保留上次的结果
export async function rememberBootColor(id, dim = 0) {
  const rgb = await averageRgb(id, dim);
  if (rgb === undefined) return null;
  saveBootColor(rgb);
  return isLightRgb(rgb);
}

// 等当前壁纸图片解码完。揭开页面之前调用，免得揭开时图片还没画出来，又闪一下底色。
export async function preloadWallpaper(id) {
  const w = list.find((x) => x.id === id);
  const url = w && w.type === 'image' ? urls.get(w.id) : null;
  if (!url) return;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
  } catch (e) {
    // 解码失败就不等了，boot.js 里还有 1.5 秒的兜底
  }
}

export async function addImageWallpaper(file) {
  const w = {
    id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'image',
    name: file.name || '图片',
    blob: file,
    addedAt: Date.now(),
  };
  await idbPut('wallpapers', w);
  urls.set(w.id, URL.createObjectURL(w.blob));
  list.push(w);
  return w;
}

// 预设渐变用固定 id，好处是 IndexedDB 的 put 天然幂等：
// 即使多个新标签页同时启动、都去补同一张预设，也只会有一张，不会累积。
// id 留空时才用随机 id（目前没有这种情况，保留这个能力以防以后要加非预设渐变）。
export const PRESET_GRADIENT_IDS = [
  'preset-white', 'preset-1', 'preset-2', 'preset-3', 'preset-4', 'preset-5', 'preset-6',
];

export async function addGradientWallpaper(value, name = '渐变', id) {
  const w = {
    id: id || ('g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    type: 'gradient',
    name,
    value,
    addedAt: Date.now(),
  };
  await idbPut('wallpapers', w);
  // 固定 id 重复 put 时不要往 list 里塞第二份
  const i = list.findIndex((x) => x.id === w.id);
  if (i >= 0) list[i] = w;
  else list.push(w);
  return w;
}

// 渐变预设只在第一次使用时补一次。
// 以前是「一张渐变都不剩就全部补回来」，用户删掉后重开插件又会出现，这里用标记位避免。
const SEED_KEY = 'gradientsSeeded';

export async function ensureGradientPresets() {
  let seeded = false;
  try {
    const r = await chrome.storage.local.get(SEED_KEY);
    seeded = !!(r && r[SEED_KEY]);
  } catch (e) {
    seeded = false;
  }

  // 所有预设（含纯白）只在首次安装时播种一次。
  // 播种完打上标记，之后用户主动删掉的渐变/纯白都不会再自动回来，
  // 想找回就在设置里点「补回渐变壁纸」，或恢复出厂设置。
  if (seeded) return false;

  let changed = false;
  for (let i = 0; i < GRADIENTS.length; i++) {
    if (list.some((w) => w.id === PRESET_GRADIENT_IDS[i])) continue;
    await addGradientWallpaper(GRADIENTS[i], i === 0 ? '纯白' : `渐变 ${i + 1}`, PRESET_GRADIENT_IDS[i]);
    changed = true;
  }
  try {
    await chrome.storage.local.set({ [SEED_KEY]: true });
  } catch (e) {
    console.warn('[lite-newtab] 记录渐变预设标记失败', e);
  }
  return changed;
}

// 用户手动点「补回渐变壁纸」时才重新加，已经存在的同一张不会重复加。
// 白色那张用固定 id 和名字，其余按 id 或 value 匹配。
export async function restoreGradientPresets() {
  let added = 0;
  for (let i = 0; i < GRADIENTS.length; i++) {
    const exists = list.some((w) => w.type === 'gradient' &&
      (w.id === PRESET_GRADIENT_IDS[i] || w.value === GRADIENTS[i]));
    if (exists) continue;
    await addGradientWallpaper(GRADIENTS[i], i === 0 ? '纯白' : `渐变 ${i + 1}`, PRESET_GRADIENT_IDS[i]);
    added++;
  }
  return added;
}

// 填充方式与对齐位置：cover 铺满、contain 完整显示、fill 拉伸
export function applyWallpaperLayout({ fit = 'cover', position = 'center' } = {}) {
  const size = fit === 'contain' ? 'contain' : fit === 'fill' ? '100% 100%' : 'cover';
  for (const layer of [front, back]) {
    if (!layer) continue;
    layer.style.backgroundSize = size;
    layer.style.backgroundPosition = position;
  }
}

// 完全恢复出厂：清掉壁纸库（含用户导入的图片），释放 object URL，重新播种渐变预设。
// 返回纯白那张的 id，供调用方设为当前壁纸。
export async function resetWallpapers() {
  for (const id of urls.keys()) {
    try { URL.revokeObjectURL(urls.get(id)); } catch (e) {}
  }
  urls.clear();
  list = [];
  try {
    await idbClear('wallpapers');
  } catch (e) {
    console.warn('[lite-newtab] 清空壁纸库失败', e);
  }
  try {
    await chrome.storage.local.remove('gradientsSeeded');
  } catch (e) {
    console.warn('[lite-newtab] 清除渐变标记失败', e);
  }
  await ensureGradientPresets();
  const white = list.find((w) => w.id === PRESET_GRADIENT_IDS[0]) ||
    list.find((w) => w.type === 'gradient' && w.name === '纯白');
  return white ? white.id : (list[0] && list[0].id) || '';
}

export async function removeWallpaper(id) {
  const i = list.findIndex((w) => w.id === id);
  if (i < 0) return;
  const w = list[i];
  list.splice(i, 1);
  if (urls.has(id)) {
    URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
  }
  await idbDelete('wallpapers', id);
  return w;
}

export function nextWallpaperId(currentId, dir = 1) {
  if (!list.length) return null;
  const i = list.findIndex((w) => w.id === currentId);
  return list[(i + dir + list.length) % list.length].id;
}

export function randomWallpaperId(currentId) {
  if (list.length < 2) return list.length ? list[0].id : null;
  const pool = list.filter((w) => w.id !== currentId);
  return pool[Math.floor(Math.random() * pool.length)].id;
}

export function configureRotation(settings, onRotate) {
  if (rotateTimer) {
    clearInterval(rotateTimer);
    rotateTimer = null;
  }
  if (!settings.wallpaper.random || list.length < 2) return;
  const minutes = Math.max(1, Number(settings.wallpaper.interval) || 30);
  rotateTimer = setInterval(onRotate, minutes * 60000);
}
