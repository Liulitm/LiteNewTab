# Lite New Tab 商店上架文案

以下内容可直接复制到 Microsoft Partner Center 的 Edge 扩展提交页面。名称和简介如与当地语言版本要求不同，可只保留中文版本。

隐私政策链接（Partner Center 的隐私政策栏填写这一项）：
https://liulitm.github.io/LiteNewTab/store/privacy-policy.html

## 名称

Lite New Tab

## 简短描述（不超过 132 个字符）

干净的新标签页：壁纸、搜索框、常用网站图标、Dock 和便签。数据只存本机，没有账号，没有多余组件。

## 详细描述

Lite New Tab 是一个轻量的新标签页扩展，只保留最常用的几样东西：

- 壁纸：自带多张渐变壁纸，也可以导入本地图片；可以定时换图或随机换图。
- 搜索框：内置必应搜索，也可以切换其他搜索引擎或添加自定义搜索引擎；支持搜索建议。
- 图标宫格：常用网站一目了然，可以添加网站、建文件夹、拖拽排序，也可以自己上传图标。
- Dock：底部常驻或鼠标靠近才出现，放最常用的网站。
- 便签：直接在主页上记临时事项，可以拖动、改大小、固定和收起，自动保存。
- 外观：可切换完整模式和简洁模式，配色跟随壁纸或系统，也可以指定字体。

所有设置、图标、便签和壁纸都保存在这台电脑本地，不需要注册账号，也没有服务器同步。设置页的「数据」里可以导出或导入备份压缩包，换电脑时一键迁移。

默认安装时只申请本地存储和浏览器图标缓存权限，以及内置图标服务和搜索建议接口的域名权限。读取网站页面来查找网站声明的图标是可选权限，默认不开启；需要时到「设置 → 宫格 → 网站图标」点击授权，随时可以撤销。

## 详细描述（英文）

```
Lite New Tab is a lightweight new tab extension that keeps only what you use most:

- Wallpapers: built-in gradient wallpapers plus local image import. Rotate on a timer or shuffle randomly.
- Search box: built-in Bing search plus other search engines, or add your own; supports search suggestions.
- Icon grid: your favorite sites at a glance. Add sites, create folders, drag to reorder, or upload your own icons.
- Dock: keep your most-used sites at the bottom, always visible or shown only when the cursor approaches.
- Notes: write quick reminders right on the new tab page. Drag, resize, pin or collapse them; everything saves automatically.
- Appearance: switch between full and compact modes, match colors to the wallpaper or system, or pick your own font.

All settings, icons, notes and wallpapers stay on this computer. No account, no server sync. Export or import a backup archive from the Data section to move everything to a new PC.

By default Lite New Tab requests only local storage, the browser's favicon cache and a few fixed domains for the built-in icon services and search suggestion APIs. Reading your site pages to find declared icons is an optional permission that is off by default; enable it from Settings > Grid > Site icons when you want it, and revoke it at any time.
```

## 分类

生产力 / 新标签页

## 隐私政策

https://liulitm.github.io/LiteNewTab/store/privacy-policy.html

## 联系方式

1017114828@qq.com

## 搜索关键词（如页面要求）

新标签页、主页、壁纸、搜索、书签、便签、Dock、极简

## 权限用途说明（提交时填写的备注）

- `storage`：在本机保存设置、网站列表、便签、搜索历史和图标缓存。数据只保存在 chrome.storage.local，不发送到任何服务器。
- `favicon`：用浏览器内置的 `/_favicon/` 图标缓存作为网站图标的兜底来源，读取的是浏览器本地缓存。
- `host_permissions` 中的 `https://api.iconify.design/*`：获取常见网站的内置矢量图标（SVG）。
- `host_permissions` 中的 `https://favicon.im/*`、`https://favicon.so/*`：当内置矢量图和网站自身图标都取不到时，用第三方图标服务兜底显示网站图标。
- `host_permissions` 中的 `https://api.bing.com/*`、`https://suggestqueries.google.com/*`、`https://www.baidu.com/*`、`https://duckduckgo.com/*`：为内置的四个搜索引擎提供搜索建议。搜索词仅在输入时发给当前选中的搜索引擎。
- `optional_host_permissions` 中的 `*://*/*`：可选权限，默认未授予。用户在「设置 → 宫格 → 网站图标」点击「读取网站图标」后才会申请，用于读取用户自己添加的网站页面的 `<link rel="icon">` 等图标声明，以便挑选该网站自己的图标。扩展不向网页注入脚本、不修改网页内容，也不收集或上传网页数据。
- 自定义搜索引擎填写了建议接口时，保存时会单独请求该接口所在域名的权限；如果用户拒绝，搜索本身仍然可以直接打开搜索结果页。

## 数据处理披露（Partner Center 表单参考）

扩展没有开发者服务器，也不做统计或分析。以下数据仅保存在用户本机：设置、网站与图标配置、便签、搜索历史、壁纸和上传的图标图片。可能离开本机的数据只有：

1. 用户在搜索框输入或选中的搜索词：发送给当前搜索引擎（及其建议接口）以获得搜索结果和候选词；
2. 用户添加网站时，为获取图标向该网站或第三方图标服务发出的请求（未授予可选权限时不会读取网站页面，只使用固定图标服务）；
3. 从 `api.iconify.design` 等公开图标服务获取图标文件。

扩展不出售、不共享用户数据，不向开发者或第三方传输分析数据。详情见隐私政策。

## 审核员测试说明

1. 在 Edge 中加载扩展后打开新标签页，即可看到搜索框、图标宫格、Dock 和右上角两个按钮（切换简洁模式、设置）。
2. 打开右上角「设置」，可看到外观、搜索框、宫格、便签、Dock、壁纸、引擎、数据八个分页。
3. 「设置 → 宫格 → 网站图标」里有「读取网站图标」按钮，点击会弹出可选权限确认框；不授权不影响其他功能。
4. 添加自定义搜索引擎时，只有填写了建议接口才会在保存时申请该接口的域名权限。
5. 所有功能离线可用（搜索建议和图标抓取依赖网络，失败时静默降级）。

## 上架前自查清单

- [x] `manifest.json` 为 Manifest V3，去掉未使用的 `action` 字段
- [x] 默认权限最小化，网页读取改为可选权限
- [x] 无远程脚本、无 `eval`、无内容脚本注入
- [x] 300×300 商店图标：`store/logo-300x300.png`
- [x] 1280×800 截图 3 张：`store/screenshot-*.png`
- [x] 隐私政策：`store/privacy-policy.md` / `.html`，已托管到 https://liulitm.github.io/LiteNewTab/store/privacy-policy.html
- [x] 权限用途、数据披露、审核测试说明：本文档
- [ ] 在 Partner Center 创建账号并提交扩展包（zip，根目录为 manifest.json）
- [ ] 首次提交后等待认证；如需隐藏上架，把可见性设为 Hidden

## 打包提示

提交用的 zip 只需要包含扩展运行文件，不要把 `store/`、`README.md` 和 `.git` 打进去：

```
manifest.json
newtab.html
css/
js/
icons/
```

可以直接用压缩工具选中以上文件打包，或在仓库外运行：

```powershell
Compress-Archive -Path manifest.json,newtab.html,css,js,icons -DestinationPath lite-new-tab-1.0.0.zip -Force
```
