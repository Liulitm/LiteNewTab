// 搜索框的即时理解：网址直开、日期、单位换算、算式求值，以及本地搜索历史和保留的搜索内容的读写。
// 这里的判断只看输入本身，不发任何请求；看不懂就返回 null，交回给普通搜索建议。

const HISTORY_KEY = 'searchHistory';
const HISTORY_MAX = 12;

// ---------- 搜索历史 ----------
let history = [];

export async function initHistory() {
  try {
    const r = await chrome.storage.local.get(HISTORY_KEY);
    const raw = r && r[HISTORY_KEY];
    history = Array.isArray(raw)
      ? raw.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()).slice(0, HISTORY_MAX)
      : [];
  } catch (e) {
    history = [];
  }
  return history;
}

export function getHistory() {
  return history;
}

export function rememberSearch(q) {
  const v = String(q || '').trim();
  if (!v) return history;
  history = [v, ...history.filter((x) => x !== v)].slice(0, HISTORY_MAX);
  try {
    chrome.storage.local.set({ [HISTORY_KEY]: history }).catch(() => {});
  } catch (e) {}
  return history;
}

export function clearHistory() {
  history = [];
  try {
    chrome.storage.local.remove(HISTORY_KEY).catch(() => {});
  } catch (e) {}
}

// ---------- 保留的搜索内容 ----------
// 只存在当前标签页的会话里：从搜索框跳走再回来（同一个标签页后退也算）还能恢复，
// 关掉标签页就清掉，新开的新标签页不会带上旧内容。
const DRAFT_KEY = 'searchDraft';

export function loadSearchDraft() {
  try {
    return sessionStorage.getItem(DRAFT_KEY) || '';
  } catch (e) {
    return '';
  }
}

export function saveSearchDraft(value) {
  try {
    const v = String(value ?? '');
    if (v) sessionStorage.setItem(DRAFT_KEY, v);
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch (e) {}
}

export function clearSearchDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch (e) {}
}

// ---------- 网址 ----------
// 只认常见的顶级域名。像 vue.js 这样的输入，js 不在列表里，会老老实实拿去搜索。
const COMMON_TLDS = new Set(
  (
    'com cn net org edu gov mil int info biz name pro io co ai dev app me tv cc xyz top site online store shop club vip ' +
    'work life world today news blog wiki tech cloud design art media agency studio group team company solutions services ' +
    'network systems digital software code link live email space fun run one page website host press chat games game video ' +
    'music photo photos pics zone center city global plus best cool fans love family home house land market mobi asia sh ly ' +
    'to gg fm am de uk us jp kr fr ru hk tw mo sg au ca in it es nl se no fi dk ch at be pl br mx nz ie pt cz gr tr il ae ' +
    'sa id th vn my ph pk bd eg za ar cl pe ua kz by ro hu bg hr sk si rs lt lv ee is lu mc cat jobs travel museum aero ' +
    'coop tel post xxx academy accountant actor archi audio auto bar bargains beer bid bike bio black blue boutique build ' +
    'builders business cab cafe camera camp capital cards care careers cash casino catering ceo cheap church claims clothing ' +
    'coffee college community computer condos construction consulting contractors cooking country coupons courses credit ' +
    'cricket cruises dance date dating deals degree delivery democrat dental diamonds diet direct directory discount doctor ' +
    'dog domains download earth education energy engineer engineering enterprises equipment estate events exchange expert ' +
    'express fail faith farm fashion finance financial fish fishing fit fitness flights florist flowers football forsale ' +
    'foundation fund furniture fyi gallery garden gift gifts gives glass golf graphics gratis green gripe guide guitars guru ' +
    'haus healthcare help here hiphop hockey holdings holiday horse hospital immo immobilien industries ink institute insure ' +
    'international investments irish jetzt jewelry kaufen kim kitchen kiwi law lawyer lease legal lgbt limited limo loan ' +
    'loans lol london luxury maison management map marketing mba med menu miami moda mom money movie navy new ninja nyc ' +
    'organic partners parts party pet pharmacy pink pizza place plumbing poker productions properties property pub recipes ' +
    'red rehab reise reisen rent rentals repair report republican rest restaurant review reviews rich rip rocks rodeo sale ' +
    'salon school schule science sexy shiksha shoes shopping show singles skin ski soccer social solar soy study style ' +
    'sucks supplies supply support surf surgery tattoo tax taxi tennis theater tickets tips tires tokyo tools tours town ' +
    'toys trade training tube university uno vacations vegas ventures vet viajes villas vin vision vodka vote voting voyage ' +
    'watch webcam wedding whoswho wien win wine works wtf yoga'
  ).split(/\s+/)
);

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::\d{1,5})?(?:[/?#][^\s]*)?$/;
const LOCALHOST_RE = /^localhost(?::\d{1,5})?(?:[/?#][^\s]*)?$/i;
const WWW_RE = /^www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?(?:[/?#][^\s]*)?$/i;
const DOMAIN_RE = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})(?::\d{1,5})?(?:[/?#][^\s]*)?$/i;

// 返回 { href, text }，href 是拿来打开的地址，text 是输入框里原本的样子
function asUrl(q) {
  if (/\s/.test(q)) return null;
  let candidate = null;
  if (/^https?:\/\/\S+$/i.test(q)) {
    candidate = q;
  } else if (WWW_RE.test(q)) {
    candidate = 'https://' + q;
  } else if (LOCALHOST_RE.test(q)) {
    candidate = 'http://' + q;
  } else if (IPV4_RE.test(q)) {
    const m = IPV4_RE.exec(q);
    if (m.slice(1, 5).every((x) => Number(x) <= 255)) candidate = 'http://' + q;
  } else {
    const m = DOMAIN_RE.exec(q);
    if (m && COMMON_TLDS.has(m[2].toLowerCase())) candidate = 'https://' + q;
  }
  if (!candidate) return null;
  try {
    return { href: new URL(candidate).href, text: q };
  } catch (e) {
    return null;
  }
}

// ---------- 数字格式化 ----------
// 去掉浮点运算的尾巴：0.1 + 0.2 显示 0.3，而不是 0.30000000000000004
function formatNumber(n, digits = 12) {
  if (!Number.isFinite(n)) return null;
  if (Object.is(n, -0)) n = 0;
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-9) {
    return n.toExponential(6).replace(/\.?0+e/, 'e');
  }
  return String(Number(n.toPrecision(digits)));
}

// ---------- 日期 ----------
const DATE_TOKEN_SRC = '(今天|明天|昨天|\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2})';
const DATE_ONLY_RE = new RegExp(`^${DATE_TOKEN_SRC}$`);
const DATE_DIFF_RE = new RegExp(`^${DATE_TOKEN_SRC}\\s*(?:到|至|~|～|-)\\s*${DATE_TOKEN_SRC}$`);
const DATE_ADD_RE = new RegExp(`^${DATE_TOKEN_SRC}\\s*([+-])\\s*(\\d+)\\s*(天|日|周|星期|个月|月|年)$`);

// 把日期词换算成 UTC 午夜的毫秒数；不合法的日期返回 null
function dayNumber(tok) {
  const t = String(tok || '').trim();
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (t === '今天') return today;
  if (t === '明天') return today + 86400000;
  if (t === '昨天') return today - 86400000;
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return ms;
}

function dateText(ms) {
  const d = new Date(ms);
  const iso =
    d.getUTCFullYear() +
    '-' +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getUTCDate()).padStart(2, '0');
  return { iso, full: `${iso}（周${'日一二三四五六'[d.getUTCDay()]}）` };
}

// 加减月份时把日夹到目标月的最后一天：1 月 31 日加一个月是 2 月 28 / 29 日
function addMonths(ms, n) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(y, m + n, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return Date.UTC(ty, tm, Math.min(day, last));
}

function asDate(q) {
  const only = DATE_ONLY_RE.exec(q);
  if (only) {
    const ms = dayNumber(only[1]);
    if (ms === null) return null;
    const t = dateText(ms);
    return {
      kind: 'date',
      key: 'date:' + q,
      tag: '日期',
      text: t.full,
      copy: t.iso,
      hint: '回车复制日期',
    };
  }

  const diff = DATE_DIFF_RE.exec(q);
  if (diff) {
    const a = dayNumber(diff[1]);
    const b = dayNumber(diff[2]);
    if (a === null || b === null) return null;
    const days = Math.round(Math.abs(b - a) / 86400000);
    return {
      kind: 'date',
      key: 'date:' + q,
      tag: '日期计算',
      text: days === 0 ? `${diff[1]} 和 ${diff[2]} 是同一天` : `${diff[1]} 与 ${diff[2]} 相差 ${days} 天`,
      copy: `${days} 天`,
      hint: '回车复制结果',
    };
  }

  const add = DATE_ADD_RE.exec(q);
  if (add) {
    const base = dayNumber(add[1]);
    if (base === null) return null;
    const sign = add[2] === '-' ? -1 : 1;
    const n = Number(add[3]);
    if (!Number.isFinite(n) || n > 100000) return null;
    const unit = add[4];
    let ms = base;
    if (unit === '天' || unit === '日') ms = base + sign * n * 86400000;
    else if (unit === '周' || unit === '星期') ms = base + sign * n * 7 * 86400000;
    else if (unit === '个月' || unit === '月') ms = addMonths(base, sign * n);
    else if (unit === '年') ms = addMonths(base, sign * n * 12);
    const t = dateText(ms);
    return {
      kind: 'date',
      key: 'date:' + q,
      tag: '日期计算',
      text: `${add[1]} ${add[2]} ${n} ${unit} = ${t.full}`,
      copy: t.iso,
      hint: '回车复制结果',
    };
  }
  return null;
}

// ---------- 单位换算 ----------
// 每个维度的单位都换算到同一个基准值；温度单独处理
const UNIT_DIMS = {
  length: {
    m: 1, '米': 1, km: 1000, '公里': 1000, '千米': 1000, cm: 0.01, '厘米': 0.01, '公分': 0.01,
    mm: 0.001, '毫米': 0.001, in: 0.0254, '英寸': 0.0254, inch: 0.0254,
    ft: 0.3048, '英尺': 0.3048, foot: 0.3048, feet: 0.3048, yd: 0.9144, '码': 0.9144, yard: 0.9144,
    mi: 1609.344, '英里': 1609.344, mile: 1609.344, miles: 1609.344,
    '尺': 1 / 3, '寸': 1 / 30, '丈': 10 / 3, '里': 500,
  },
  mass: {
    kg: 1, '千克': 1, '公斤': 1, g: 0.001, '克': 0.001, mg: 1e-6, '毫克': 1e-6, t: 1000, '吨': 1000,
    '斤': 0.5, '两': 0.05, lb: 0.45359237, '磅': 0.45359237, oz: 0.028349523125, '盎司': 0.028349523125,
  },
  area: {
    '平方米': 1, m2: 1, '㎡': 1, '平方厘米': 0.0001, cm2: 0.0001, '公顷': 10000, ha: 10000,
    '亩': 2000 / 3, '平方公里': 1e6, '平方千米': 1e6, km2: 1e6, '平方英尺': 0.09290304, ft2: 0.09290304,
    '英亩': 4046.8564224, acre: 4046.8564224,
  },
  volume: {
    l: 1, '升': 1, '公升': 1, ml: 0.001, '毫升': 0.001, '立方米': 1000, m3: 1000,
    '立方厘米': 0.001, cm3: 0.001, '加仑': 3.785411784, gal: 3.785411784,
  },
  data: {
    b: 1, '字节': 1, kb: 1024, '千字节': 1024, mb: 1024 ** 2, '兆字节': 1024 ** 2,
    gb: 1024 ** 3, '吉字节': 1024 ** 3, tb: 1024 ** 4, pb: 1024 ** 5,
  },
  time: {
    ms: 0.001, '毫秒': 0.001, s: 1, '秒': 1, '分钟': 60, min: 60, '小时': 3600, h: 3600,
    '天': 86400, '日': 86400, '周': 604800, '星期': 604800,
  },
  speed: {
    'm/s': 1, '米每秒': 1, '米/秒': 1, 'km/h': 1 / 3.6, '公里每小时': 1 / 3.6, '千米每小时': 1 / 3.6,
    '公里/小时': 1 / 3.6, '千米/小时': 1 / 3.6, mph: 0.44704, 'mi/h': 0.44704, '节': 0.514444, kt: 0.514444,
  },
  temp: {
    c: 'c', '摄氏度': 'c', '摄氏': 'c', f: 'f', '华氏度': 'f', '华氏': 'f', k: 'k', '开尔文': 'k',
  },
};

function normUnit(u) {
  return String(u || '')
    .trim()
    .toLowerCase()
    .replace(/℃/g, 'c')
    .replace(/℉/g, 'f')
    .replace(/[°º]/g, '')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/\s+/g, '');
}

const UNIT_LOOKUP = new Map();
for (const [dim, units] of Object.entries(UNIT_DIMS)) {
  for (const [name, factor] of Object.entries(units)) {
    UNIT_LOOKUP.set(normUnit(name), { dim, factor });
  }
}

const UNIT_RE = new RegExp(
  '^([+-]?\\d+(?:\\.\\d+)?)\\s*([a-zA-Z0-9\\u4e00-\\u9fa5°℃℉²³/]+)\\s*' +
    '(?:to|in|->|=>|=|等于|换算成|换算为|换成|转成)\\s*' +
    '([a-zA-Z0-9\\u4e00-\\u9fa5°℃℉²³/]+)$',
  'i'
);

function asUnit(q) {
  const m = UNIT_RE.exec(q);
  if (!m) return null;
  const a = UNIT_LOOKUP.get(normUnit(m[2]));
  const b = UNIT_LOOKUP.get(normUnit(m[3]));
  if (!a || !b || a.dim !== b.dim) return null;
  const v = Number(m[1]);
  if (!Number.isFinite(v)) return null;
  let out;
  if (a.dim === 'temp') {
    const c = a.factor === 'c' ? v : a.factor === 'f' ? ((v - 32) * 5) / 9 : v - 273.15;
    out = b.factor === 'c' ? c : b.factor === 'f' ? (c * 9) / 5 + 32 : c + 273.15;
  } else {
    out = (v * a.factor) / b.factor;
  }
  const text = formatNumber(out, 10);
  if (text === null) return null;
  return {
    kind: 'unit',
    key: 'unit:' + q,
    tag: '单位换算',
    text: `${m[1]} ${m[2]} = ${text} ${m[3]}`,
    copy: `${text} ${m[3]}`,
    hint: '回车复制结果',
  };
}

// ---------- 算式 ----------
// 自己写一个小解析器，不用 eval：
//   expr  := term (('+'|'-') term)*
//   term  := unary (('*'|'/') unary)*
//   unary := ('+'|'-') unary | power
//   power := postfix ('^' unary)?        // 右结合，2^3^2 = 512
//   postfix := primary ('%')*            // 百分号当后缀，50% = 0.5
//   primary := number | '(' expr ')'

function parseArith(src) {
  let i = 0;
  const s = src;
  const peek = () => s[i];

  function number() {
    const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error('bad');
    i += m[0].length;
    const n = Number(m[0]);
    if (!Number.isFinite(n)) throw new Error('bad');
    return n;
  }

  function primary() {
    if (peek() === '(') {
      i++;
      const v = expr();
      if (peek() !== ')') throw new Error('bad');
      i++;
      return v;
    }
    return number();
  }

  function postfix() {
    let v = primary();
    while (peek() === '%') {
      i++;
      v /= 100;
    }
    return v;
  }

  function power() {
    const base = postfix();
    if (peek() === '^') {
      i++;
      return Math.pow(base, unary());
    }
    return base;
  }

  function unary() {
    if (peek() === '+') {
      i++;
      return unary();
    }
    if (peek() === '-') {
      i++;
      return -unary();
    }
    return power();
  }

  function term() {
    let v = unary();
    while (peek() === '*' || peek() === '/') {
      const op = s[i++];
      const r = unary();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }

  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = s[i++];
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  const result = expr();
  if (i !== s.length) throw new Error('bad');
  return result;
}

function asCalc(q) {
  const s = q
    .replace(/＋/g, '+')
    .replace(/－/g, '-')
    .replace(/[＊×]/g, '*')
    .replace(/[／÷]/g, '/')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/．/g, '.')
    .replace(/％/g, '%')
    .replace(/＾/g, '^')
    .replace(/\*\*/g, '^')
    .replace(/\s+/g, '');
  if (!s) return null;
  // 至少得有一个运算符号，单独的数字不当成算式
  if (!/[+\-*/^%()]/.test(s)) return null;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return null;
  if (!/^[0-9.+\-*/^%()]+$/.test(s)) return null;
  let value;
  try {
    value = parseArith(s);
  } catch (e) {
    return null;
  }
  const text = formatNumber(value);
  if (text === null) return null;
  return {
    kind: 'calc',
    key: 'calc:' + s,
    tag: '计算结果',
    text: `${q.replace(/\s+/g, ' ')} = ${text}`,
    copy: text,
    hint: '回车复制结果',
  };
}

// ---------- 对外入口 ----------
// 返回 null 表示看不懂；否则返回：
//   { kind: 'url', url, tag, text, hint, copy }
//   { kind: 'calc' | 'unit' | 'date', tag, text, hint, copy }
export function interpretQuery(raw) {
  const q = String(raw ?? '').trim();
  if (!q) return null;

  const u = asUrl(q);
  if (u) {
    return {
      kind: 'url',
      key: 'url:' + u.href,
      url: u.href,
      tag: '打开网址',
      text: u.text,
      hint: '回车打开',
      copy: u.href,
    };
  }

  // 长得像单个日期（哪怕日期不合法）就别再当算式拆开算了
  if (DATE_ONLY_RE.test(q)) return asDate(q);

  const date = asDate(q);
  if (date) return date;

  const unit = asUnit(q);
  if (unit) return unit;

  return asCalc(q);
}
