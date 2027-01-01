// 默认配置和初始数据

export function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

export const DEFAULT_SETTINGS = {
  // 配置格式版本。2 起「离底边距离」从像素改成了视口高度的百分比，
  // 老数据读进来时按这个版本号判断要不要换算一次
  cfgVersion: 2,
  // 默认跟随壁纸明暗自动配色：首次打开是白色壁纸，配浅色面板，看起来干净
  theme: 'wallpaper',
  openInNewTab: true,
  minimal: false,
  font: '',
  search: {
    show: true,
    engine: 'bing',
    width: 620,
    height: 46,
    opacity: 0.72,
    radius: 23,
    showEngine: true,
    // 边打字边显示候选词。关掉就只剩纯输入框
    suggest: true,
    // 记下搜过的关键词，输入框为空时显示最近几条（只存在本机，可在设置里关掉或清空）
    history: true,
    // 从搜索框跳转打开网页后，回到这个新标签页时输入框里还留着刚才的内容
    keepQuery: true,
    // 背景模糊，默认 0。模糊会让背景发白，透明度低的时候尤其明显，所以单独给一个开关
    blur: 0,
    // 阴影浓度，0 是不要阴影
    shadow: 0.18,
    // 搜索框下沿离页面底边的距离，单位是视口高度的百分比（1 表示 1vh）。
    // 用百分比而不是像素：换显示器时相对位置不变，不会在 27 寸上跑到下面、笔记本上跑到外面
    bottom: 0,
    // true 表示不自己定位，搜索框留在页面上方；一旦拖过滑块就变成 false
    bottomAuto: true,
  },
  grid: { cols: 8, iconSize: 64, gap: 18, showLabels: true },
  // 便签：桌面上的一张浮层，参数在设置 → 便签里调
  note: {
    // 新建时的默认大小（像素）
    width: 300,
    height: 320,
    // 底色透明度。拉到 0 就只剩模糊和描边
    opacity: 0.32,
    // 背景模糊，便签默认开一点，壁纸透上来更好看
    blur: 18,
    radius: 16,
    // 阴影浓度。默认比原来轻一些，便签贴在一起时不会糊成一团
    shadow: 0.22,
  },
  dock: {
    // 首次使用默认常驻，一眼就能看到 Dock 里有什么
    mode: 'always',
    // Dock 离底边的距离，单位同样是视口高度的百分比
    offset: 1.5,
    iconSize: 52,
    gap: 10,
    padX: 12,
    padY: 10,
    opacity: 0.55,
    // 阴影浓度
    shadow: 0.28,
    // Dock 外框的圆角（像素）。默认 32 和原来的观感一致
    radius: 32,
    triggerZone: 160,
    // 弹出 / 收起动画时长（毫秒）
    anim: 320,
  },
  wallpaper: {
    current: '',
    blur: 0,
    dim: 0.22,
    transition: true,
    random: false,
    interval: 30,
    // cover 铺满、contain 完整显示、fill 拉伸
    fit: 'cover',
    // 图片在框里的对齐位置
    position: 'center',
  },
};

// suggest 是搜索建议接口：url 里 %s 是关键词，parse 对应 suggest.js 里的解析器。
// 没写 suggest 的引擎就不显示建议（自定义添加的引擎默认没有）。
export const DEFAULT_ENGINES = [
  {
    id: 'bing',
    name: '必应',
    url: 'https://www.bing.com/search?q=%s',
    suggest: { url: 'https://api.bing.com/qsonhs.aspx?type=cb&q=%s', parse: 'bing' },
  },
  {
    id: 'google',
    name: 'Google',
    url: 'https://www.google.com/search?q=%s',
    suggest: { url: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s', parse: 'osjson' },
  },
  {
    id: 'baidu',
    name: '百度',
    url: 'https://www.baidu.com/s?wd=%s',
    suggest: { url: 'https://www.baidu.com/sugrec?prod=pc&wd=%s', parse: 'baidu' },
  },
  {
    id: 'ddg',
    name: 'DuckDuckGo',
    url: 'https://duckduckgo.com/?q=%s',
    suggest: { url: 'https://duckduckgo.com/ac/?q=%s&type=list', parse: 'osjson' },
  },
];

export function makeSite(name, url, extra = {}) {
  return { id: uid(), type: 'site', name, url, icon: { kind: 'auto' }, order: 0, ...extra };
}

export function makeFolder(name, children = []) {
  return { id: uid(), type: 'folder', name, children, order: 0 };
}

export function defaultSites() {
  const list = [
    ['必应', 'https://www.bing.com'],
    ['GitHub', 'https://github.com'],
    ['知乎', 'https://www.zhihu.com'],
    ['哔哩哔哩', 'https://www.bilibili.com'],
    ['微博', 'https://weibo.com'],
    ['淘宝', 'https://www.taobao.com'],
    ['京东', 'https://www.jd.com'],
    ['网易邮箱', 'https://mail.163.com'],
  ];
  return list.map(([name, url], i) => makeSite(name, url, { order: i }));
}

// Dock 默认放 GitHub 和 B站，首次打开就有两个能点的图标，不至于只有个空壳
export function defaultDock() {
  return [
    makeSite('GitHub', 'https://github.com', { order: 0 }),
    makeSite('哔哩哔哩', 'https://www.bilibili.com', { order: 1 }),
  ];
}

export const GRADIENTS = [
  // 第一张是白色，作为首次使用的默认壁纸；跟随壁纸配色时会得到浅色面板
  'linear-gradient(135deg, #ffffff, #e6eaf0)',
  'linear-gradient(135deg, #2b3a55, #101216)',
  'linear-gradient(135deg, #1f4e5f, #0b2027)',
  'linear-gradient(135deg, #5b3a6b, #1a1024)',
  'linear-gradient(135deg, #7a4b2a, #1d130c)',
  'linear-gradient(135deg, #2e5c4a, #0e1c17)',
  'linear-gradient(135deg, #34466b, #131a2b)',
];
