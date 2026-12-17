// 新标签页第一帧的底色和配色。
//
// 这个文件必须在页面第一次画出来之前执行完，所以有两个限制：
//   1. 不能用模块脚本，模块脚本是延后执行的，等它跑起来第一帧早就画完了
//   2. 不能内联写进 newtab.html，扩展页面的 CSP 禁止内联脚本
//
// 底色由 wallpaper.js 在切换壁纸时算好存在 localStorage 里，这里同步读出来写进 --boot-color。
// 配色选了「跟随壁纸」时，wallpaper.js 还会把算出来的主题存在 boot-theme 里，
// 这里一并设好 data-theme，这样换了明暗差别大的壁纸也不会先闪一帧错的配色。
// 用 localStorage 是因为它能同步读；chrome.storage 只能异步读，等它返回第一帧已经画出来了。

(function () {
  var root = document.documentElement;

  try {
    var color = localStorage.getItem('boot-color');
    if (color && /^#[0-9a-f]{6}$/i.test(color)) root.style.setProperty('--boot-color', color);
  } catch (e) {
    // 读不到就用样式表里的默认深色
  }

  try {
    var theme = localStorage.getItem('boot-theme');
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  } catch (e) {
    // 读不到就等模块脚本去设
  }

  // 模块脚本出错或者读取卡住时，页面也不能一直空白
  setTimeout(function () {
    root.classList.remove('booting');
  }, 1500);
})();
