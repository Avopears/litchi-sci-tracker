// 本机数据，全部在 chrome.storage.local：
//   ms        { 稿件 id: 记录 }
//   prov      { 平台 id: 运行状态 }（enabled、status、message、okAt、nextAt、data: 适配器自己的数据……）
//   settings  设置（含你添加的 AIP、SciCloud 期刊网站和 Elsevier 追踪编号，还有设置页上卡片的排法）
//   log       运行日志，最多 300 条
//   vault     加密的账号（见 vault.js）
//   people    常用作者信息（见 people.js）

import { cleanLayout } from './layout.js';
import { merge } from './merge.js';

export const THEMES = ['auto', 'light', 'dark'];
/** 设置页的字号，四档（见 ui.css 末尾「设置页的字号」）。 */
export const TEXT_SIZES = ['small', 'normal', 'large', 'larger'];
export const DEFAULT_SETTINGS = { intervalMin: 60, notify: true, lang: 'auto', theme: 'auto', textSize: 'normal', aipSites: [], scicloudSites: [], elsevierTracks: [], cardLayout: null };
export const INTERVAL_CHOICES = [30, 60, 120, 240, 720];

const area = () => chrome.storage.local;

// 所有「读出来、改一下、写回去」排成一队，互相不会覆盖。
let tail = Promise.resolve();
export function locked(fn) {
  const run = tail.then(fn);
  tail = run.catch(() => {});
  return run;
}

export async function read(key, fallback) {
  const got = await area().get(key);
  return got[key] ?? fallback;
}

/** fn 拿到当前值，返回新值；返回 undefined 表示不改。 */
export function mutate(key, fallback, fn) {
  return locked(async () => {
    const current = await read(key, fallback);
    const next = await fn(current);
    if (next === undefined) return current;
    await area().set({ [key]: next });
    return next;
  });
}

export async function getSettings() {
  const saved = await read('settings', {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  if (!INTERVAL_CHOICES.includes(merged.intervalMin)) merged.intervalMin = DEFAULT_SETTINGS.intervalMin;
  if (!['auto', 'zh', 'en'].includes(merged.lang)) merged.lang = 'auto';
  if (!THEMES.includes(merged.theme)) merged.theme = 'auto';
  if (!TEXT_SIZES.includes(merged.textSize)) merged.textSize = 'normal';
  if (!Array.isArray(merged.aipSites)) merged.aipSites = [];
  if (!Array.isArray(merged.elsevierTracks)) merged.elsevierTracks = [];
  if (!Array.isArray(merged.scicloudSites)) merged.scicloudSites = [];
  merged.cardLayout = cleanLayout(merged.cardLayout);
  return merged;
}
export const setSettings = (patch) => mutate('settings', {}, (current) => ({ ...current, ...patch }));

export const getManuscripts = () => read('ms', {});

/** 并入一次查询的结果，返回变化列表。 */
export function applyResults(providerId, found, options) {
  let changes = [];
  return mutate('ms', {}, (all) => {
    const out = merge(all, providerId, found, options);
    changes = out.changes;
    return out.next;
  }).then(() => changes);
}

export const editManuscripts = (fn) => mutate('ms', {}, (all) => fn({ ...all }));

export async function getProviderState(id) {
  return (await read('prov', {}))[id] || {};
}
export const getAllProviderState = () => read('prov', {});

/** patch 是对象时合并进去；是函数时拿当前状态算出新的整个状态。 */
export function patchProviderState(id, patch) {
  return mutate('prov', {}, (all) => {
    const current = all[id] || {};
    return { ...all, [id]: typeof patch === 'function' ? patch(current) : { ...current, ...patch } };
  }).then((all) => all[id]);
}

/** 运行日志。绝不要把账号、密码、令牌写进来。 */
export function log(source, message, level = 'info') {
  const entry = { t: Date.now(), source, level, message: String(message).slice(0, 400) };
  (level === 'error' ? console.warn : console.log)(`[${source}] ${entry.message}`);
  return mutate('log', [], (list) => [...list, entry].slice(-300)).catch(() => {});
}

export const clearEverything = () => locked(() => area().clear());
