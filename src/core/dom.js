// service worker 里没有 DOMParser，也没有 matchMedia：把 HTML 交给 offscreen 文档解析，拿回纯数据；
// 浏览器现在是浅色还是深色，也问它。

let starting = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  starting ||= chrome.offscreen
    .createDocument({ url: 'src/offscreen.html', reasons: ['DOM_PARSER', 'MATCH_MEDIA'], justification: '解析投稿网站返回的 HTML 页面；看浏览器是浅色还是深色，好换工具栏图标' })
    .catch((e) => {
      // 两处同时创建时，后一个会报「只能有一个」，当作已经有了
      if (!/single offscreen/i.test(String(e?.message))) throw e;
    })
    .finally(() => (starting = null));
  await starting;
}

/** @param {'aipPage'|'loginForm'} name 解析器名，见 src/parse/index.js */
export async function parse(name, html, url) {
  await ensureOffscreen();
  const reply = await chrome.runtime.sendMessage({ to: 'litchi-offscreen', name, html, url });
  if (!reply?.ok) throw new Error(`解析失败（${name}）：${reply?.error || '没有回应'}`);
  return reply.data;
}

/** 浏览器现在是不是深色。 */
export async function prefersDark() {
  await ensureOffscreen();
  const reply = await chrome.runtime.sendMessage({ to: 'litchi-offscreen', name: 'prefersDark' });
  return reply?.data === true;
}
