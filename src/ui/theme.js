// 页面一出现就用上次选的主题，免得先闪一下系统的颜色。
// 真正的设置存在 chrome.storage 里（settings.theme），这里读的是它在 localStorage 里的副本；
// 界面的脚本载入后会再按真正的设置校正一次（common.js 的 applyTheme）。
// 这个文件要在样式表之前、以普通脚本的方式载入，所以不是模块，也不依赖别的文件。
(() => {
  let theme = 'auto';
  try {
    theme = localStorage.getItem('litchi-theme') || 'auto';
  } catch {
    // 读不到就跟随系统
  }
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  // 设置页的字号也一样：先用上次选的，免得页面出来以后字再跳一下（common.js 的 applyTextSize 会再校正）
  try {
    const size = localStorage.getItem('litchi-size');
    if (size) document.documentElement.dataset.size = size;
  } catch {
    // 读不到就是标准大小
  }
})();
