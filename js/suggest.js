// 搜索建议：边打字边向当前搜索引擎要候选词，显示在搜索框下面。
//
// 各家的建议接口都不一样，返回格式也不同，所以每个引擎在 defaults.js 里带一份自己的
// suggest 配置（{ url, parse }）。url 里用 %s 占位关键词，parse 负责把响应转成字符串数组。
//
// 几个实际约束：
// - Google / DuckDuckGo 的建议接口在国内网络下连不上，失败就安静地不显示，不弹错误。
// - 百度的 su 接口是 GBK 编码，直接读会乱码；改用 sugrec，它是纯 UTF-8 JSON。
// - 请求要防抖，并且用 AbortController 取消上一次，避免慢响应把新结果覆盖掉。

const DEBOUNCE = 220;
const TIMEOUT = 5000;
const CACHE_MAX = 120;

let timer = 0;
let controller = null;
let seq = 0;
const cache = new Map();   // 'engineId\u0000关键词' -> string[]

function cacheKey(engineId, q) {
  return engineId + '\u0000' + q;
}

function cacheGet(k) {
  const v = cache.get(k);
  if (v === undefined) return undefined;
  // 命中的挪到末尾，后面按 LRU 淘汰
  cache.delete(k);
  cache.set(k, v);
  return v;
}

function cacheSet(k, v) {
  cache.set(k, v);
  while (cache.size > CACHE_MAX) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
}

// 各家解析器。都尽量容错：格式变了就返回空数组，不抛错
export const PARSERS = {
  // Bing: {"AS":{"Results":[{"Type":"VS","Suggests":[{"Txt":"..."}]}]}}
  bing(text) {
    const data = JSON.parse(text);
    const out = [];
    for (const r of data?.AS?.Results || []) {
      for (const s of r.Suggests || []) {
        if (s && typeof s.Txt === 'string' && s.Txt) out.push(s.Txt);
      }
    }
    return out;
  },

  // 百度 sugrec: {"q":"...","g":[{"type":"sug","q":"微信"}, ...]}
  baidu(text) {
    const data = JSON.parse(text);
    const out = [];
    for (const item of data?.g || []) {
      if (item && typeof item.q === 'string' && item.q) out.push(item.q);
    }
    return out;
  },

  // Google / DDG 的 firefox 客户端格式：["关键词", ["建议1", "建议2", ...]]
  osjson(text) {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) return [];
    const list = Array.isArray(data[1]) ? data[1] : [];
    return list.filter((s) => typeof s === 'string' && s);
  },
};

// 权限检查失败时直接返回空数组；没权限就当作没有建议。成功时返回字符串数组（最长 10 条）
export async function fetchSuggest(engine, q) {
  if (!engine || !engine.suggest || !engine.suggest.url || !q) return [];
  const url = engine.suggest.url.replace('%s', encodeURIComponent(q));
  const parse = PARSERS[engine.suggest.parse] || PARSERS.osjson;

  // 自定义引擎的建议接口可能不在默认主机权限里，没有权限就直接返回空，不发请求
  if (typeof chrome !== 'undefined' && chrome.permissions?.contains) {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        const allowed = await chrome.permissions.contains({ origins: [`${u.protocol}//${u.hostname}/*`] });
        if (!allowed) return [];
      }
    } catch {
      return [];
    }
  }

  if (controller) controller.abort();
  const mine = new AbortController();
  controller = mine;
  const t = setTimeout(() => mine.abort(), TIMEOUT);

  try {
    const r = await fetch(url, { signal: mine.signal, credentials: 'omit' });
    clearTimeout(t);
    if (!r.ok) return [];
    const text = await r.text();
    const list = parse(text);
    return Array.isArray(list) ? list.slice(0, 10) : [];
  } catch (e) {
    clearTimeout(t);
    // 被新的输入取消掉的，不是错误
    if (e && e.name === 'AbortError') return null;
    return [];
  } finally {
    if (controller === mine) controller = null;
  }
}

// 防抖 + 缓存。onResult 收到建议数组；被更新的一次输入取代时不回调。
export function requestSuggest(engine, q, onResult) {
  clearTimeout(timer);
  if (!engine || !engine.suggest || !q) {
    if (controller) {
      controller.abort();
      controller = null;
    }
    onResult([]);
    return;
  }

  const key = cacheKey(engine.id, q);
  const hit = cacheGet(key);
  if (hit) {
    onResult(hit);
    return;
  }

  const mySeq = ++seq;
  timer = setTimeout(async () => {
    const list = await fetchSuggest(engine, q);
    // 期间又输入了新的关键词，这次的结果作废
    if (mySeq !== seq) return;
    if (list === null) return;
    cacheSet(key, list);
    onResult(list);
  }, DEBOUNCE);
}

export function cancelSuggest() {
  clearTimeout(timer);
  seq += 1;
  if (controller) {
    controller.abort();
    controller = null;
  }
}
