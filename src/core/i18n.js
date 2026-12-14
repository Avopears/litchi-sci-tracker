// 界面语言：中文是原文，英文查对照表（i18n-en.js）。
//   t('已结束 {n} 篇', { n })   界面自己的文字：按当前语言取，再把 {名字} 换成值
//   tx(text)                     存下来的文字（各平台的提示、运行记录、状态里的中文片段）：
//                                后台一律按中文原样存，显示时才翻译。这样切换语言马上全部生效，
//                                后台也不用知道现在是什么语言。带变量的句子按对照表里的 {名字} 当通配去对。
// 对照表里没有的句子原样显示中文，不会出错。test/core.test.js 会扫一遍源码，保证没有漏翻的。

import { EN } from './i18n-en.js';

export const LANGS = ['auto', 'zh', 'en'];
const CJK = /[一-鿿]/;
let lang = 'zh';

/** 设置里的值（auto、zh、en）→ 实际用的语言。auto 跟浏览器的界面语言走。 */
export function resolveLang(setting, system = globalThis.navigator?.language || 'zh') {
  if (setting === 'zh' || setting === 'en') return setting;
  return /^zh\b/i.test(system) ? 'zh' : 'en';
}

export function setLang(setting, system) {
  lang = resolveLang(setting, system);
  return lang;
}
export const getLang = () => lang;

/** 英文里的复数：{s:n} 在 n 是 1 时为空，否则是 s。 */
const fill = (text, vars) => text.replace(/\{s:(\w+)\}/g, (_, key) => (Number(vars[key]) === 1 ? '' : 's')).replace(/\{(\w+)\}/g, (all, key) => vars[key] ?? all);

export function t(text, vars) {
  const out = lang === 'en' && Object.hasOwn(EN, text) ? EN[text] : text;
  return vars ? fill(out, vars) : out;
}

/** 对照表里有没有这句（界面翻译静态网页时用）。 */
export const hasEnglish = (text) => Object.hasOwn(EN, text);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let templates = null;
/** 对照表里带 {名字} 的句子 → 正则。固定文字多的排前面：先试最具体的。 */
function compile() {
  templates = [];
  for (const key of Object.keys(EN)) {
    if (!/\{\w+\}/.test(key)) continue;
    const names = [];
    let fixed = 0;
    const source = key
      .split(/(\{\w+\})/)
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        if (!name) {
          fixed += part.length;
          return escape(part);
        }
        // 同一个名字出现第二次：必须和第一次一样
        if (names.includes(name)) return `\\${names.indexOf(name) + 1}`;
        names.push(name);
        return '([\\s\\S]+?)';
      })
      .join('');
    templates.push({ key, names, fixed, pattern: new RegExp(`^${source}$`) });
  }
  templates.sort((a, b) => b.fixed - a.fixed);
}

/** 翻译一段存下来的文字。不是中文、或者对不上任何句子的，原样返回。 */
export function tx(text, depth = 0) {
  if (lang !== 'en' || typeof text !== 'string' || !CJK.test(text)) return text;
  if (Object.hasOwn(EN, text)) return EN[text];
  if (depth > 3) return text;
  if (!templates) compile();
  for (const { key, names, pattern } of templates) {
    const found = pattern.exec(text);
    if (!found) continue;
    const vars = {};
    // 变量里可能还套着一句（「没读到：连不上 xxx」），也可能是用顿号连起来的一串
    names.forEach((name, i) => (vars[name] = tx(found[i + 1].trim(), depth + 1).replace(/[、，]\s*/g, ', ')));
    return fill(EN[key], vars);
  }
  return text;
}
