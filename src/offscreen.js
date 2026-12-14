// offscreen 文档：只做一件事，用浏览器的 DOMParser 解析后台交来的 HTML。
import { PARSERS } from './parse/index.js';

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.to !== 'litchi-offscreen') return false;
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
