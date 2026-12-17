// 存储层：全部存在本地 chrome.storage.local。
// 每个网站 / Dock 图标各占一个键（s:<id> / d:<id>），改动时只写变化的键。

import { DEFAULT_SETTINGS, DEFAULT_ENGINES, defaultSites, defaultDock } from './defaults.js';

const P_SITE = 's:';
const P_DOCK = 'd:';

export const store = {
  state: null,
  lastFlushAt: 0,
};

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const siteKey = (id) => P_SITE + id;
const dockKey = (id) => P_DOCK + id;

// 「离底边距离」原来存的是像素，cfgVersion 2 起改成视口高度的百分比。
// 老数据读进来时换算一次，用户不用重新调。用版本号判断，不去猜数值大小：
// 自动模式下搜索框在页面顶部，读数能到 85% 以上，单看数值分不出新老。
const OLD_PX_BASE = 960;

function pxToPct(value, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, Math.round((n / OLD_PX_BASE) * 100 * 10) / 10);
}

function migrateSettings(out) {
  const from = Number(out.cfgVersion) || 1;
  if (from < 2) {
    if (out.search) out.search.bottom = pxToPct(out.search.bottom, 90);
    if (out.dock) out.dock.offset = pxToPct(out.dock.offset, 12);
    out.cfgVersion = 2;
  }
  return out;
}

function mergeSettings(saved) {
  const out = structuredClone(DEFAULT_SETTINGS);
  if (!saved || typeof saved !== 'object') return out;
  for (const [k, v] of Object.entries(saved)) {
    const base = out[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base === 'object') {
      Object.assign(base, v);
    } else {
      out[k] = v;
    }
  }
  return migrateSettings(out);
}

// 老版本存的引擎数据里没有 suggest 字段，这里按 id 从默认配置补上。
// 用户自己添加的引擎（id 不在默认里）保持原样，没有建议接口就不显示候选词。
function withSuggest(list) {
  return list.map((e) => {
    if (e.suggest !== undefined) return e;
    const def = DEFAULT_ENGINES.find((d) => d.id === e.id);
    return def && def.suggest ? { ...e, suggest: def.suggest } : e;
  });
}

function parse(raw) {
  const out = {
    meta: raw.meta && typeof raw.meta === 'object' ? raw.meta : { updatedAt: 0, initialized: false },
    settings: mergeSettings(raw.settings),
    engines: Array.isArray(raw.engines) && raw.engines.length ? withSuggest(raw.engines) : structuredClone(DEFAULT_ENGINES),
    sites: [],
    dock: [],
  };
  for (const [k, v] of Object.entries(raw)) {
    if (!v || !v.id) continue;
    if (k.startsWith(P_SITE)) out.sites.push(v);
    else if (k.startsWith(P_DOCK)) out.dock.push(v);
  }
  out.sites.sort(byOrder);
  out.dock.sort(byOrder);
  return out;
}

function toRaw(state) {
  const raw = { meta: state.meta, settings: state.settings, engines: state.engines };
  for (const s of state.sites) raw[siteKey(s.id)] = s;
  for (const d of state.dock) raw[dockKey(d.id)] = d;
  return raw;
}

const isItemKey = (k) => k.startsWith(P_SITE) || k.startsWith(P_DOCK);

async function writeLocalAll(state) {
  const raw = toRaw(state);
  const existing = await chrome.storage.local.get(null);
  const stale = Object.keys(existing).filter((k) => isItemKey(k) && !(k in raw));
  await chrome.storage.local.set(raw);
  if (stale.length) await chrome.storage.local.remove(stale);
}

// ---------- 写入队列（合并短时间内的多次修改） ----------
const pending = new Map();
const removals = new Set();
let timer = null;

function schedule() {
  if (!timer) timer = setTimeout(() => { flushNow(); }, 180);
}

function queueSet(key, value) {
  pending.set(key, value);
  removals.delete(key);
  schedule();
}

function queueRemove(key) {
  pending.delete(key);
  removals.add(key);
  schedule();
}

export async function flushNow() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const st = store.state;
  if (!st) return;

  const obj = {};
  for (const [k, v] of pending) obj[k] = v;
  pending.clear();
  const del = [...removals];
  removals.clear();

  st.meta.updatedAt = Date.now();
  obj.meta = st.meta;
  store.lastFlushAt = Date.now();

  await chrome.storage.local.set(obj);
  if (del.length) await chrome.storage.local.remove(del);
}

// ---------- 读 ----------
export async function loadState() {
  const localRaw = await chrome.storage.local.get(null);
  const state = parse(localRaw);

  if (!state.meta.initialized) {
    state.settings = mergeSettings({});
    state.sites = defaultSites();
    state.dock = defaultDock();
    state.meta.initialized = true;
    await writeLocalAll(state);
  }

  store.state = state;
  return state;
}

// ---------- 写 ----------
export function setSetting(path, value) {
  const keys = path.split('.');
  let target = store.state.settings;
  for (let i = 0; i < keys.length - 1; i++) target = target[keys[i]];
  target[keys[keys.length - 1]] = value;
  queueSet('settings', store.state.settings);
}

export function saveSettings() {
  queueSet('settings', store.state.settings);
}

export function putSite(item) {
  queueSet(siteKey(item.id), item);
}

export function putSites(list) {
  for (const it of list) queueSet(siteKey(it.id), it);
}

export function removeSite(id) {
  queueRemove(siteKey(id));
}

export function putDock(item) {
  queueSet(dockKey(item.id), item);
}

export function putDockAll(list) {
  for (const it of list) queueSet(dockKey(it.id), it);
}

export function removeDock(id) {
  queueRemove(dockKey(id));
}

export function saveEngines(list) {
  store.state.engines = list;
  queueSet('engines', list);
}

// 恢复默认设置：保留网站和 Dock
export function resetSettings() {
  store.state.settings = mergeSettings({});
  queueSet('settings', store.state.settings);
}

// 完全恢复出厂：清掉所有本地数据，重建初始状态。
// 壁纸和上传图标存在 IndexedDB，由各模块自己清；这里只管 chrome.storage.local。
export async function factoryResetStore() {
  await chrome.storage.local.clear();
  const state = {
    meta: { updatedAt: 0, initialized: true },
    settings: mergeSettings({}),
    engines: structuredClone(DEFAULT_ENGINES),
    sites: defaultSites(),
    dock: defaultDock(),
  };
  await writeLocalAll(state);
  store.state = state;
  return state;
}

export async function clearSites() {
  const st = store.state;
  for (const s of st.sites) queueRemove(siteKey(s.id));
  for (const d of st.dock) queueRemove(dockKey(d.id));
  st.sites = [];
  st.dock = [];
  await flushNow();
}

export async function replaceAll(data) {
  const st = store.state;
  st.settings = mergeSettings(data.settings);
  st.engines = Array.isArray(data.engines) && data.engines.length ? withSuggest(data.engines) : structuredClone(DEFAULT_ENGINES);
  st.sites = (data.sites || []).map((s, i) => ({ ...s, order: i }));
  st.dock = (data.dock || []).map((d, i) => ({ ...d, order: i }));
  st.meta.initialized = true;

  const localRaw = await chrome.storage.local.get(null);
  const stale = Object.keys(localRaw).filter(isItemKey);
  if (stale.length) await chrome.storage.local.remove(stale);

  pending.clear();
  removals.clear();
  for (const [k, v] of Object.entries(toRaw(st))) pending.set(k, v);
  await flushNow();
}

// 判断这次 storage 变化是不是「别人改的」。
// 自己写入的数据和内存里的一致，直接忽略，避免界面被自己的保存动作重绘。
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = stable(v[k]);
    return out;
  }
  return v;
}

const same = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export function isExternalChange(changes) {
  const st = store.state;
  if (!st) return true;
  for (const [key, ch] of Object.entries(changes)) {
    const nv = ch.newValue;
    if (key === 'settings') {
      if (!same(nv, st.settings)) return true;
    } else if (key === 'engines') {
      if (!same(nv, st.engines)) return true;
    } else if (key === 'meta') {
      if (!same(nv, st.meta)) return true;
    } else if (key.startsWith(P_SITE) || key.startsWith(P_DOCK)) {
      const list = key.startsWith(P_SITE) ? st.sites : st.dock;
      const cur = list.find((x) => x.id === (nv && nv.id));
      if (nv === undefined) {
        if (list.some((x) => (key.startsWith(P_SITE) ? P_SITE : P_DOCK) + x.id === key)) return true;
      } else if (!cur || !same(cur, nv)) {
        return true;
      }
    }
  }
  return false;
}
