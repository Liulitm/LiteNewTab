// 图标：自动取网站图标、手动上传、首字母三种来源。
//
// 「自动」的思路：先用浏览器自带的图标缓存（本地、不走网络、瞬间出结果）顶上，
// 同时去找更准更清晰的，找到后无缝换掉。
// 找的顺序按可信度分档：品牌矢量图标 → 网站页面里自己声明的图标 → 约定俗成的路径 → 第三方图标服务。
// 结果会记在本地存储里，下次打开新标签页直接用，不用重新找。

import { idbGet, idbClear } from './db.js';

const CACHE_KEY = 'iconCache';
// 改过取图策略就升一位，旧缓存里那些糊图、占位图地址会自动作废
const CACHE_VERSION = 'v7';
const LOCAL_SIZE = 128; // 浏览器图标缓存能给出的最大尺寸
// 高分屏上图标要放大 1.5～2 倍显示，128 的图放大后就是糊的，所以门槛定在 256
const SHARP_ENOUGH = 256;
const VECTOR_SCORE = 300; // 矢量图按「刚好够清晰」计分，优先于小尺寸位图、让位于更大的位图
const TIMEOUT = 4000;
const PAGE_TIMEOUT = 6000; // 抓网页找图标声明的时间上限
const HTML_LIMIT = 400000; // 只看网页开头这么多字符，图标声明都在 head 里

// ---------- 主机权限 ----------
// 默认安装时只拿到各搜索引擎建议接口和第三方图标服务的域名权限。
// 用户添加的网站、自定义建议接口属于其它站点，要等用户点「允许读取网站」授予可选权限。
export const OPTIONAL_ORIGINS = ['*://*/*'];
// 这些主机不在可选权限里（它们已经写在 manifest 的 host_permissions 中），不向用户申请
const FIXED_HOSTS = new Set(['api.iconify.design', 'favicon.im', 'favicon.so']);

function originPattern(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

const hasPermission = (p) =>
  typeof chrome.permissions?.contains === 'function' ? chrome.permissions.contains(p) : Promise.resolve(true);

// 这一页所属的主机是否被允许读取。固定域名和本地图标缓存不需要权限
export async function canReadPage(pageUrl) {
  const u = originPattern(pageUrl);
  if (!u) return false;
  try {
    if (FIXED_HOSTS.has(new URL(pageUrl).hostname)) return true;
  } catch {
    return false;
  }
  return hasPermission({ origins: [u] });
}

// 读取网站声明的图标、抓取 SVG 查看形状都要先有对应主机的权限，
// 否则跨域 fetch 会被浏览器拒绝，在控制台留下一串报错。没有权限就直接跳过这一档。
// blob:、data:、chrome-extension: 等非 http(s) 地址本来就随扩展页面可用，不需要主机权限。
async function canFetch(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
  if (typeof chrome.permissions?.contains !== 'function') return true;
  return hasPermission({ origins: [originPattern(url)] });
}

// 当前是否已授予所有可选主机权限（用于设置页显示状态）
export async function hasAllSiteAccess() {
  return hasPermission({ origins: OPTIONAL_ORIGINS });
}

// 申请所有网站的可选权限，由设置页的按钮点击触发
export async function requestSiteAccess() {
  if (typeof chrome.permissions?.request !== 'function') return false;
  try {
    return await chrome.permissions.request({ origins: OPTIONAL_ORIGINS });
  } catch {
    return false;
  }
}

// 撤回可选主机权限
export async function revokeSiteAccess() {
  if (typeof chrome.permissions?.remove !== 'function') return false;
  try {
    return await chrome.permissions.remove({ origins: OPTIONAL_ORIGINS });
  } catch {
    return false;
  }
}

// 有权限变化时通知页面重新渲染图标
export function onPermissionsChanged(fn) {
  if (typeof chrome.permissions?.onAdded?.addListener === 'function') {
    chrome.permissions.onAdded.addListener(fn);
    chrome.permissions.onRemoved.addListener(fn);
  }
}

// 常见网站的矢量图标（Iconify），能拿到就永远清晰。
// 键是完整主机名（只去掉 www.），不做子域名合并：不同子域名常常有各自不同的图标
// （platform.deepseek.com 是黑鲸、chat.deepseek.com 是蓝鲸、docs.qq.com 是腾讯文档），
// 合并成主域名就会把它们的图标都换成主站那一个。
// 值是若干个 [图标名, 颜色]：按顺序试，第一个能加载的就用它（同一个品牌在不同图标集里重名很常见，
// 某个集可能超时或没有收录）。颜色是单色图标在深浅两种壁纸上都看得清的取值；写 null 表示图标自带颜色。
const BRAND_VECTORS = {
  'github.com': [['simple-icons/github', '#8b949e'], ['mdi/github', '#8b949e']],
  'zhihu.com': [['simple-icons/zhihu', '#1772f6'], ['ri/zhihu-fill', '#1772f6'], ['ant-design/zhihu-outlined', '#1772f6']],
  'bilibili.com': [['simple-icons/bilibili', '#fb7299'], ['ri/bilibili-fill', '#fb7299']],
  'weibo.com': [['simple-icons/sinaweibo', '#e6162d'], ['ri/weibo-fill', '#e6162d']],
  'taobao.com': [['simple-icons/taobao', '#ff5000'], ['ri/taobao-fill', '#ff5000']],
  'douban.com': [['simple-icons/douban', '#007722']],
  'baidu.com': [['simple-icons/baidu', '#2932e1']],
  'wechat.com': [['simple-icons/wechat', '#07c160']],
  'qq.com': [['simple-icons/qq', '#12b7f5']],
  'deepseek.com': [
    ['simple-icons/deepseek', '#4d6bfe'],
    ['ri/deepseek-fill', '#4d6bfe'],
    ['mingcute/deepseek-fill', '#4d6bfe'],
    ['logos/deepseek-icon', null],
  ],
  'netflix.com': [['simple-icons/netflix', '#e50914']],
  'spotify.com': [['simple-icons/spotify', '#1db954']],
  'steamcommunity.com': [['simple-icons/steam', '#66c0f4']],
  'steampowered.com': [['simple-icons/steam', '#66c0f4']],
  'discord.com': [['simple-icons/discord', '#5865f2']],
  'instagram.com': [['simple-icons/instagram', '#e1306c']],
  'telegram.org': [['simple-icons/telegram', '#26a5e4']],
  'wikipedia.org': [['simple-icons/wikipedia', '#3366cc']],
  'youtube.com': [['simple-icons/youtube', '#ff0000']],
  'google.com': [['simple-icons/google', '#4285f4']],
  'x.com': [['simple-icons/x', '#e7e9ea']],
  'twitter.com': [['simple-icons/x', '#e7e9ea']],
  'microsoft.com': [['simple-icons/microsoft', '#00a4ef']],
  'apple.com': [['simple-icons/apple', '#a2aaad']],
  'amazon.com': [['simple-icons/amazon', '#ff9900']],
  'twitch.tv': [['simple-icons/twitch', '#9146ff']],
  'linkedin.com': [['simple-icons/linkedin', '#0a66c2']],
  'facebook.com': [['simple-icons/facebook', '#1877f2']],
  'whatsapp.com': [['simple-icons/whatsapp', '#25d366']],
  'notion.so': [['simple-icons/notion', '#8a8f98']],
  'openai.com': [['simple-icons/openai', '#10a37f']],
  'anthropic.com': [['simple-icons/anthropic', '#d97757']],
  'docker.com': [['simple-icons/docker', '#2496ed']],
  'npmjs.com': [['simple-icons/npm', '#cb3837']],
  'stackoverflow.com': [['simple-icons/stackoverflow', '#f48024']],
  'medium.com': [['simple-icons/medium', '#00ab6c']],
  'slack.com': [['simple-icons/slack', '#e01e5a']],
  'bing.com': [['simple-icons/microsoftbing', '#0078d4']],
};

const uploadUrls = new Map();
const resolved = new Map();
const inflight = new Map();
let persisted = {};
let persistTimer = null;

// 缓存键里带上「当前是否有读取网站权限」：授权后不会继续用未授权时存下的本地缓存图，
// 撤销后也不会继续用授权时从网页里取到的图标。缓存格式变了，升一位版本让旧缓存整体退役
let accessFlag = '0';

export function initIcons() {
  return Promise.all([
    hasAllSiteAccess().then((ok) => {
      accessFlag = ok ? '1' : '0';
    }).catch(() => {}),
    chrome.storage.local.get(CACHE_KEY).then((r) => {
      const all = (r && r[CACHE_KEY]) || {};
      // 旧版本的缓存直接丢掉，免得占空间又用不上
      persisted = {};
      let dropped = false;
      for (const [k, v] of Object.entries(all)) {
        if (k.startsWith(CACHE_VERSION + '|')) persisted[k] = v;
        else dropped = true;
      }
      if (dropped) chrome.storage.local.set({ [CACHE_KEY]: persisted }).catch(() => {});
    }).catch(() => {
      persisted = {};
    }),
  ]).then(() => undefined);
}

// 权限变化时刷新内存缓存：清掉已算好的结果，让每个图标按新权限重新挑选来源。
// 本地缓存（persisted）的键带 accessFlag，不会串用
export async function refreshAccessState() {
  try {
    accessFlag = (await hasAllSiteAccess()) ? '1' : '0';
  } catch {}
  resolved.clear();
  inflight.clear();
  declaredMemo.clear();
}

function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    chrome.storage.local.set({ [CACHE_KEY]: persisted }).catch(() => {});
  }, 400);
}

export function faviconUrl(pageUrl, size = LOCAL_SIZE) {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.toString();
}

export function letterColor(name) {
  let h = 0;
  for (const ch of String(name || '?')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `hsl(${h % 360} 52% 46%)`;
}

export function firstLetter(name) {
  return (String(name || '?').trim().slice(0, 1) || '?').toUpperCase();
}

export function letterTile(name) {
  const el = document.createElement('span');
  el.className = 'letter';
  el.textContent = firstLetter(name);
  el.style.background = letterColor(name);
  return el;
}

function uploadUrl(key) {
  if (uploadUrls.has(key)) return Promise.resolve(uploadUrls.get(key));
  return idbGet('icons', key)
    .then((blob) => {
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      uploadUrls.set(key, url);
      return url;
    })
    .catch(() => null);
}

export function forgetUpload(key) {
  const url = uploadUrls.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    uploadUrls.delete(key);
  }
}

// 完全恢复出厂：清掉内存缓存、上传图标的 object URL 和 IndexedDB 里的上传图标
export async function resetIcons() {
  for (const url of uploadUrls.values()) {
    try { URL.revokeObjectURL(url); } catch (e) {}
  }
  uploadUrls.clear();
  resolved.clear();
  inflight.clear();
  persisted = {};
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    await idbClear('icons');
  } catch (e) {
    console.warn('[lite-newtab] 清空图标缓存失败', e);
  }
  try {
    await chrome.storage.local.remove(CACHE_KEY);
  } catch (e) {
    console.warn('[lite-newtab] 清除图标缓存记录失败', e);
  }
}

// ---------- 抓网页，找网站自己声明的图标 ----------
const declaredMemo = new Map();

async function fetchText(url, timeout = PAGE_TIMEOUT, limit = HTML_LIMIT) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', redirect: 'follow' });
    if (!res.ok) return null;
    const text = await res.text();
    return text.slice(0, limit);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function tagAttr(tag, name) {
  const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
  if (!m) return '';
  return m[2] ?? m[3] ?? m[4] ?? '';
}

// 只认这几种 rel。mask-icon 是 Safari 固定标签页用的单色蒙版，拿来当图标会是一块黑，不取
const ICON_RELS = /(?:^|\s)(?:icon|shortcut|apple-touch-icon|apple-touch-icon-precomposed)(?:\s|$)/i;

// 网站页面里 <link rel="icon"> 声明的图标，按「矢量优先、声明尺寸大的优先」排好。
// 这是最准的一档：网站自己说哪个是它的图标，比任何猜的路径都可靠。
async function declaredIcons(pageUrl) {
  let host;
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    return [];
  }
  if (declaredMemo.has(host)) return declaredMemo.get(host);

  const p = (async () => {
    // 没有这一页的主机权限就不去读网页
    if (!(await canReadPage(pageUrl))) return [];
    const html = await fetchText(pageUrl);
    if (!html) return [];
    const seen = new Set();
    const out = [];
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0];
      if (!ICON_RELS.test(tagAttr(tag, 'rel'))) continue;
      const href = tagAttr(tag, 'href');
      if (!href) continue;
      let abs;
      try {
        abs = new URL(href, pageUrl).toString();
      } catch {
        continue;
      }
      if (!/^https?:/i.test(abs)) continue;
      // 有的页面把同一个图标写了两遍
      if (seen.has(abs)) continue;
      seen.add(abs);
      const isSvg = /\.svg(?:[?#]|$)/i.test(abs) || /image\/svg/i.test(tagAttr(tag, 'type'));
      const sizes = tagAttr(tag, 'sizes');
      out.push({
        kind: isSvg ? 'vector' : 'plain',
        tier: 2,
        src: abs,
        declared: sizes ? parseInt(sizes, 10) || 0 : 0,
        checkSquare: isSvg,
      });
    }
    out.sort((a, b) => (b.kind === 'vector') - (a.kind === 'vector') || b.declared - a.declared);
    return out;
  })();

  declaredMemo.set(host, p);
  return p;
}

// SVG 的 viewBox 是不是接近正方形。横版文字标裁进方框里会缺一块，读得到就筛掉；读不到返回 null 表示不知道
async function svgIsSquare(url) {
  // 读 SVG 内容要跨域 fetch，没有该图标所在主机的权限就不去请求
  if (!(await canFetch(url))) return null;
  const txt = await fetchText(url, TIMEOUT, 200000);
  if (!txt) return null;
  const m = txt.match(/viewBox\s*=\s*["']?\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (!m) return null;
  const w = parseFloat(m[3]);
  const h = parseFloat(m[4]);
  if (!w || !h) return null;
  const r = w / h;
  return r > 0.8 && r < 1.25;
}

// 候选来源，按「可信度」分四档，档内挑最清晰的：
//   第 1 档：我们自己认得的品牌矢量图标（只按完整主机名匹配）
//   第 2 档：网站页面里自己声明的图标（<link rel="icon">）
//   第 3 档：约定俗成的路径和浏览器自带的图标缓存
//   第 4 档：第三方图标服务。只有前三档全都没有时才用——它们对没收录的网站会自己画一张
//            字母占位图（icon.horse 给 platform.deepseek.com 返回 256×256 的灰底字母 P），
//            分辨率还特别大，放进「挑最大的」里就会顶掉真图标。
// icon.horse 已经整个去掉：它是占位图的主要来源。
async function candidates(item) {
  const ic = item.icon || { kind: 'auto' };
  if (ic.kind === 'upload' && ic.value) return [{ kind: 'upload', key: ic.value, src: null, tier: 1 }];
  if (ic.kind === 'url' && ic.value) return [{ kind: 'plain', src: ic.value, tier: 1 }];
  try {
    const u = new URL(item.url);
    const origin = u.origin;
    const host = u.hostname;
    const out = [];

    // 第 1 档：认得的品牌直接用矢量图标。
    // 只按完整主机名匹配，不合并子域名：platform.deepseek.com 是黑鲸、chat.deepseek.com 是蓝鲸，
    // 合并成 deepseek.com 就会把两个都换成主站那一个。多个备选按顺序排，同分时靠前的优先
    const brand = BRAND_VECTORS[host.replace(/^www\./, '')];
    if (brand) {
      for (const [name, color] of brand) {
        out.push({
          kind: 'vector',
          tier: 1,
          src: `https://api.iconify.design/${name}.svg${color ? `?color=${encodeURIComponent(color)}` : ''}`,
        });
      }
    }

    // 第 2 档：网站页面里自己声明的图标。图标常常放在别的域名上
    // （platform.deepseek.com 的图标在 fe-static.deepseek.com），靠猜路径是猜不到的。
    // 没有该网站权限时这一档直接为空
    out.push(...(await declaredIcons(item.url)));

    // 第 3 档：约定俗成的路径 + 浏览器自带缓存
    out.push(
      { kind: 'plain', tier: 3, src: `${origin}/apple-touch-icon.png` },
      { kind: 'plain', tier: 3, src: `${origin}/apple-touch-icon-180x180.png` },
      { kind: 'plain', tier: 3, src: `${origin}/apple-touch-icon-152x152.png` },
      { kind: 'plain', tier: 3, src: `${origin}/apple-touch-icon-precomposed.png` },
      { kind: 'plain', tier: 3, src: `${origin}/android-chrome-192x192.png` },
      { kind: 'plain', tier: 3, src: `${origin}/icon-192.png` },
      { kind: 'plain', tier: 3, src: `${origin}/favicon.ico` },
      { kind: 'plain', tier: 3, src: faviconUrl(item.url, LOCAL_SIZE), local: true }
    );

    // 第 4 档：第三方图标服务，只在前三档全空时才轮到
    out.push(
      { kind: 'plain', tier: 4, src: `https://favicon.im/${host}?larger=true` },
      { kind: 'plain', tier: 4, src: `https://favicon.so/${host}` }
    );
    return out;
  } catch {
    return [];
  }
}

function probe(c, timeout = TIMEOUT) {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // 矢量图能加载就算成功，尺寸读数不可靠，单独记一个分
      const w = c.kind === 'vector' ? VECTOR_SCORE : img.naturalWidth || 0;
      resolve(ok ? { src: c.src, w, tier: c.tier || 1 } : null);
    };
    const timer = setTimeout(() => finish(false), timeout);
    img.onload = () => {
      // 横版图（文字标、banner）裁进方框会缺一块，比例太离谱的位图直接不要
      const nw = img.naturalWidth || 0;
      const nh = img.naturalHeight || 0;
      if (c.kind !== 'vector' && nw && nh) {
        const r = nw / nh;
        if (r < 0.6 || r > 1.7) return finish(false);
      }
      finish(nw > 0 || c.kind === 'vector');
    };
    img.onerror = () => finish(false);
    img.src = c.src;
  });
}

async function resolveOne(c) {
  let src = c.src;
  if (c.kind === 'upload') src = await uploadUrl(c.key);
  if (!src) return null;
  // 声明的 SVG 读得到内容就顺手看看是不是方的，横版文字标不要
  if (c.checkSquare) {
    const square = await svgIsSquare(src);
    if (square === false) return null;
  }
  return probe({ ...c, src });
}

// 分档择优：靠前的档位里只要有一个能加载，就用那一档里最清晰的，不去看后面的档位。
// 这样第三方图标服务生成的字母占位图（分辨率常常比真图标还大）没机会顶掉真图标。
async function pickTier(list) {
  const results = await Promise.all(list.map(resolveOne));
  let best = null;
  let bestIdx = -1;
  results.forEach((r, i) => {
    if (!r) return;
    if (!best || r.w > best.w || (r.w === best.w && i < bestIdx)) {
      best = r;
      bestIdx = i;
    }
  });
  return best ? best.src : null;
}

async function pick(item) {
  const list = await candidates(item);
  if (!list.length) return null;
  if (list.length === 1) {
    const r = await resolveOne(list[0]);
    return r ? r.src : null;
  }

  // 浏览器缓存里已经有够清晰的图就不发任何网络请求
  const local = list.find((c) => c.local);
  if (local) {
    const r = await resolveOne(local);
    if (r && r.w >= SHARP_ENOUGH) return r.src;
  }

  const tiers = [...new Set(list.map((c) => c.tier || 1))].sort((a, b) => a - b);
  for (const tier of tiers) {
    const inTier = list.filter((c) => (c.tier || 1) === tier);
    const src = await pickTier(inTier);
    if (src) return src;
  }
  return null;
}

function cacheKey(item) {
  const ic = item.icon || { kind: 'auto' };
  return `${CACHE_VERSION}|${accessFlag}|${item.url || ''}|${ic.kind}|${ic.value || ''}`;
}

// 返回解析后的图标地址；按「网址 + 图标设置」缓存
export function resolveIconUrl(item) {
  const ic = item.icon || { kind: 'auto' };
  if (ic.kind === 'letter' || ic.kind === 'none') return Promise.resolve(null);

  const key = cacheKey(item);
  if (resolved.has(key)) return Promise.resolve(resolved.get(key));
  if (inflight.has(key)) return inflight.get(key);

  const remembered = persisted[key];
  if (remembered) {
    resolved.set(key, remembered);
    return Promise.resolve(remembered);
  }

  const p = pick(item)
    .then((url) => {
      resolved.set(key, url);
      inflight.delete(key);
      if (url) {
        persisted[key] = url;
        persistSoon();
      }
      return url;
    })
    .catch(() => {
      inflight.delete(key);
      return null;
    });
  inflight.set(key, p);
  return p;
}

export function dropIconCache(item) {
  const ic = item.icon || { kind: 'auto' };
  const keys = ['0', '1'].map((flag) => `${CACHE_VERSION}|${flag}|${item.url || ''}|${ic.kind}|${ic.value || ''}`);
  for (const k of [...resolved.keys()]) {
    if (keys.includes(k)) resolved.delete(k);
  }
  for (const k of Object.keys(persisted)) {
    if (keys.includes(k)) delete persisted[k];
  }
  persistSoon();
}

export function buildIcon(item) {
  const box = document.createElement('div');
  box.className = 'site-icon';
  const ic = item.icon || { kind: 'auto' };
  if (ic.kind === 'letter' || ic.kind === 'none') {
    box.appendChild(letterTile(item.name));
    return box;
  }

  const fallback = () => {
    box.textContent = '';
    box.appendChild(letterTile(item.name));
  };

  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  let shown = false;
  img.addEventListener('error', () => {
    if (shown) return;
    shown = true;
    fallback();
  });

  // 先让浏览器缓存的图标立刻显示，避免出现首字母闪一下
  let instant = null;
  if (ic.kind === 'auto') {
    try {
      instant = faviconUrl(item.url, LOCAL_SIZE);
    } catch {
      instant = null;
    }
  }
  if (instant) {
    img.src = instant;
    box.appendChild(img);
  }

  resolveIconUrl(item).then((url) => {
    if (!url || !box.isConnected) {
      if (!instant && !shown) fallback();
      return;
    }
    if (url === instant) {
      shown = true;
      return;
    }
    const next = new Image();
    next.onload = () => {
      if (!box.isConnected) return;
      shown = true;
      img.src = url;
      if (!img.isConnected) {
        box.textContent = '';
        box.appendChild(img);
      }
    };
    next.onerror = () => {
      if (!shown) {
        shown = true;
        if (instant) shown = true;
        else fallback();
      }
    };
    next.src = url;
  });

  if (!instant) box.appendChild(img);
  return box;
}

// 文件夹里的一个小格子。来源和宫格图标完全一样（品牌矢量图标、网站声明的图标、上传的图片……），
// 只是先用浏览器缓存里的小图顶上，拿到更清晰的再换掉。
function fillMini(mini, child) {
  const ic = child.icon || { kind: 'auto' };
  // 退回成首字母时底色是按名字算的彩色块，字固定用白，不跟页面配色走
  const letter = () => {
    mini.textContent = firstLetter(child.name);
    mini.style.background = letterColor(child.name);
    mini.classList.add('lettered');
  };
  if (ic.kind === 'letter' || ic.kind === 'none') {
    letter();
    return;
  }

  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  // 图片地址失效时（上传的图片地址是本次运行里生成的）退回首字母，不留一个破图
  img.addEventListener('error', () => {
    img.remove();
    letter();
  });
  mini.appendChild(img);

  let instant = null;
  if (ic.kind === 'auto') {
    try {
      instant = faviconUrl(child.url, 64);
    } catch {
      instant = null;
    }
  }
  if (instant) img.src = instant;

  resolveIconUrl(child).then((url) => {
    if (!url || url === instant || !mini.isConnected) return;
    const next = new Image();
    next.onload = () => {
      if (mini.isConnected) img.src = url;
    };
    next.src = url;
  });
}

// 四宫格：不超过四个时按顺序把图标拼在一起；超过四个时前三个照常，第四格画三个点表示还有更多。
export function buildFolderIcon(folder) {
  const box = document.createElement('div');
  box.className = 'site-icon folder-icon';
  const kids = folder.children || [];
  const overflow = kids.length > 4;
  const shown = overflow ? kids.slice(0, 3) : kids.slice(0, 4);

  for (let i = 0; i < 4; i++) {
    const mini = document.createElement('div');
    mini.className = 'mini';
    const child = shown[i];
    if (child) {
      fillMini(mini, child);
    } else if (i === 3 && overflow) {
      mini.classList.add('more');
      const dots = document.createElement('div');
      dots.className = 'dots';
      for (let k = 0; k < 3; k++) dots.appendChild(document.createElement('i'));
      mini.appendChild(dots);
    }
    box.appendChild(mini);
  }
  return box;
}
