// 弹窗和设置页共用的小工具。

import { getLang, hasEnglish, LANGS, t } from '../core/i18n.js';

/** 让后台做一件事（命令见 src/background.js 的 commands）。失败时抛出带原因的错误。 */
export async function send(cmd, payload = {}) {
  const reply = await chrome.runtime.sendMessage({ cmd, ...payload });
  if (!reply?.ok) throw new Error(reply?.error || t('后台没有回应'));
  return reply.data;
}

/** 把一段文字存成文件（走浏览器的下载）。 */
export function saveFile(name, text, type) {
  const link = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/** 造一个元素：el('button', {class: 'x', onclick: fn}, '文字', 子元素…) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

const two = (n) => String(n).padStart(2, '0');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function clock(when) {
  if (!when) return '—';
  const d = new Date(when);
  const sameDay = d.toDateString() === new Date().toDateString();
  const date = sameDay ? '' : `${t('{m}月{d}日', { m: getLang() === 'en' ? MONTHS[d.getMonth()] : d.getMonth() + 1, d: d.getDate() })} `;
  return `${date}${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function day(when) {
  if (!when) return '';
  const d = new Date(when);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function ago(when, now = Date.now()) {
  if (!when) return '';
  const minutes = Math.round((now - when) / 60000);
  if (minutes < 1) return t('刚刚');
  if (minutes < 60) return t('{n} 分钟前', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('{n} 小时前', { n: hours });
  const days = Math.round(hours / 24);
  return days < 60 ? t('{n} 天前', { n: days }) : day(when);
}

/** 平台状态 → [样式, 给人看的短句]。 */
export function statusOf(state) {
  if (state?.running && Date.now() - state.running < 3 * 60000) return ['busy', t('查询中…')];
  switch (state?.status) {
    case 'ok':
      return ['ok', t('正常 · {when}查过', { when: ago(state.okAt) })];
    case 'signed-out':
      return ['warn', t('需要登录')];
    case 'rejected':
      return ['bad', t('账号登录不上')];
    case 'blocked':
      return ['warn', t('被网站拦截，稍后重试')];
    case 'network':
      return ['warn', t('网络或网站暂时有问题，稍后重试')];
    case 'changed':
      return ['bad', t('网站可能改版了')];
    case 'bug':
      return ['bad', t('出错了')];
    default:
      return ['idle', t('还没查过')];
  }
}

/**
 * 把网页里写死的中文换成当前语言：文字节点、提示和占位文字。
 * 一段里夹着 <b>、<code> 的，整段按 innerHTML 去对照表里找（对照表是自己写的固定文字，不含外来内容）。
 */
export function translatePage(doc = document) {
  if (getLang() !== 'en') return;
  const walk = (node) => {
    for (const name of ['title', 'placeholder', 'aria-label']) if (node.hasAttribute(name)) node.setAttribute(name, t(node.getAttribute(name)));
    if (node.children.length) {
      const whole = node.innerHTML.replace(/\s+/g, ' ').trim();
      if (hasEnglish(whole)) {
        node.innerHTML = t(whole);
        return;
      }
    }
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const text = child.nodeValue.trim();
        if (text) child.nodeValue = child.nodeValue.replace(text, t(text));
      } else if (child.nodeType === 1 && !['SCRIPT', 'STYLE', 'CODE'].includes(child.tagName)) walk(child);
    }
  };
  walk(doc.body);
  doc.title = t(doc.title);
}

/** 语言切换：跟随系统、中文、English 三个小按钮。选了就存下来，整页重新载入。 */
export const THEMES = ['auto', 'light', 'dark'];
const systemDark = matchMedia('(prefers-color-scheme: dark)');
let themeSetting = 'auto';

/** 按设置定下页面用浅色还是深色（写在 <html data-theme> 上，样式表只认它），并留一份副本给 theme.js。 */
export function applyTheme(setting) {
  themeSetting = THEMES.includes(setting) ? setting : 'auto';
  try {
    localStorage.setItem('litchi-theme', themeSetting);
  } catch {
    // 存不了副本只是下次打开时可能先闪一下，不碍事
  }
  const dark = themeSetting === 'dark' || (themeSetting === 'auto' && systemDark.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  return dark ? 'dark' : 'light';
}
// 选的是「跟随系统」时，系统一换，页面跟着换
systemDark.addEventListener('change', () => applyTheme(themeSetting));

/** 小图标：24×24 的线条画，[路径, 是否实心]。 */
const ICONS = {
  sun: [['M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4']],
  moon: [['M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8a8.6 8.6 0 1 0 10.8 10.8Z']],
  auto: [['M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z'], ['M12 3.2a8.8 8.8 0 0 1 0 17.6Z', true]],
  globe: [['M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6ZM3.2 12h17.6M12 3.2c2.4 2.5 3.6 5.4 3.6 8.8s-1.2 6.3-3.6 8.8c-2.4-2.5-3.6-5.4-3.6-8.8s1.2-6.3 3.6-8.8Z']],
};
const SVG = 'http://www.w3.org/2000/svg';
function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [d, solid] of ICONS[name]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    if (solid) path.setAttribute('class', 'solid');
    svg.append(path);
  }
  return svg;
}

/** 一个图标按钮，点开是几个选项；选中的那项打勾。options: [[值, 文字, 图标名]] */
function picker({ glyph, label, options, current, onPick }) {
  const box = el('details', { class: 'pick' });
  box.append(
    el('summary', { title: label, 'aria-label': label }, icon(glyph)),
    el(
      'div',
      { class: 'menu', role: 'menu', 'aria-label': label },
      el('div', { class: 'menu-title' }, label),
      ...options.map(([value, text, optionGlyph]) =>
        el(
          'button',
          {
            type: 'button',
            role: 'menuitemradio',
            class: value === current ? 'on' : '',
            'aria-checked': String(value === current),
            onclick: () => {
              box.open = false;
              if (value !== current) onPick(value);
            },
          },
          optionGlyph ? icon(optionGlyph) : null,
          el('span', {}, text),
        ),
      ),
    ),
  );
  // 同时只开一个
  box.addEventListener('toggle', () => {
    if (box.open) for (const other of document.querySelectorAll('details.pick[open]')) if (other !== box) other.open = false;
  });
  return box;
}
const closePickers = (except) => {
  for (const box of document.querySelectorAll('details.pick[open]')) if (!except || !box.contains(except)) box.open = false;
};
document.addEventListener('click', (event) => closePickers(event.target));
document.addEventListener('keydown', (event) => event.key === 'Escape' && closePickers());

const THEME_GLYPHS = { auto: 'auto', light: 'sun', dark: 'moon' };

/**
 * 右上角的两个图标：主题（跟随系统／浅色／深色）和语言。图标本身就是当前的主题。
 * 每次画界面都可以调，设置没变就什么也不做；别的页面改了设置，这里也跟着变。
 */
export function mountTools(box, settings) {
  const theme = THEMES.includes(settings.theme) ? settings.theme : 'auto';
  const lang = LANGS.includes(settings.lang) ? settings.lang : 'auto';
  const key = `${theme}|${lang}|${getLang()}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  applyTheme(theme);
  box.replaceChildren(
    picker({
      glyph: THEME_GLYPHS[theme],
      label: t('主题'),
      current: theme,
      options: [
        ['auto', t('跟随系统'), 'auto'],
        ['light', t('浅色'), 'sun'],
        ['dark', t('深色'), 'moon'],
      ],
      onPick: (value) => {
        mountTools(box, { ...settings, theme: value });
        send('settings', { patch: { theme: value } }).catch(() => {});
      },
    }),
    picker({
      glyph: 'globe',
      label: t('语言'),
      current: lang,
      options: [
        ['auto', t('跟随浏览器')],
        ['zh', '中文'],
        ['en', 'English'],
      ],
      // 换语言要整页重新载入：静态文字和动态文字一起换
      onPick: async (value) => {
        await send('settings', { patch: { lang: value } });
        location.reload();
      },
    }),
  );
}

/** 页面打开期间，存储一变就重画。 */
export function onDataChange(render) {
  let timer = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(changes.ms || changes.prov || changes.settings || changes.log || changes.people || changes.vault)) return;
    clearTimeout(timer);
    timer = setTimeout(render, 80);
  });
}
