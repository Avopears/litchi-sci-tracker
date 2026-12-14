// offscreen 文档：用浏览器的 DOMParser 解析后台交来的 HTML；另外替后台看着浏览器是浅色还是深色
// （后台是 service worker，没有 matchMedia），工具栏图标要跟着换。
import { PARSERS } from './parse/index.js';

const dark = matchMedia('(prefers-color-scheme: dark)');
// 浏览器换了深浅色：告诉后台
dark.addEventListener('change', () => void chrome.runtime.sendMessage({ type: 'litchi:scheme', dark: dark.matches }).catch(() => {}));

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.to !== 'litchi-offscreen') return false;
  if (message.name === 'prefersDark') {
    reply({ ok: true, data: dark.matches });
    return false;
  }
  try {
    const parser = PARSERS[message.name];
    if (!parser) throw new Error(`没有名为 ${message.name} 的解析器`);
    const doc = new DOMParser().parseFromString(String(message.html || ''), 'text/html');
    reply({ ok: true, data: parser(doc, message.url) });
  } catch (e) {
    reply({ ok: false, error: String(e?.message || e) });
  }
  return false;
});
