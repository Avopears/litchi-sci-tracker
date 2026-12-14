import { STAGES } from '../core/stage.js';
import { getAllProviderState, getManuscripts, getSettings } from '../core/store.js';
import { allProviders, isChecked } from '../providers/index.js';
import { setLang, t, tx } from '../core/i18n.js';
import { ago, clock, el, mountTools, onDataChange, send, statusOf, translatePage } from './common.js';
import { peoplePanel } from './people.js';

const main = document.getElementById('main');
const footer = document.getElementById('footer');
const refresh = document.getElementById('refresh');

const openTab = (url) => chrome.tabs.create({ url });

// 打开弹窗就算看过了：角标清掉，但这次打开期间新变化的稿件一直高亮着。
const fresh = new Set();

function card(ms) {
  const stage = STAGES[ms.stage] || STAGES.unknown;
  return el(
    'button',
    {
      class: `ms${fresh.has(ms.id) ? ' unread' : ''}`,
      title: t('打开投稿网站'),
      onclick: () => ms.url && openTab(ms.url),
    },
    el('div', { class: 'top' }, el('span', { class: 'journal' }, [ms.journal, ms.ref].filter(Boolean).join(' · ')), el('span', { class: `chip ${ms.stage}` }, t(stage.label))),
    el('div', { class: 'title', title: ms.title || null }, ms.title || t('（没有标题）')),
    el(
      'div',
      { class: 'status' },
      el('span', { class: `st ${ms.stage}` }, ms.gone ? t('网站上已经查不到这篇稿件') : `${tx(ms.statusText) || '—'}${ms.extra?.revised ? t('（修改稿）') : ''}`),
      el('span', { class: 'muted', title: t('状态上次变化的时间') }, ago(ms.changedAt)),
    ),
  );
}

function notice(provider, state) {
  const [tone, label] = statusOf(state);
  if (tone !== 'warn' && tone !== 'bad') return null;
  if (provider.briefSession && state.status === 'signed-out') return null;
  const needsYou = state.status === 'signed-out' || state.status === 'rejected';
  return el(
    'div',
    { class: `notice ${tone}` },
    el('p', {}, el('strong', {}, t('{name}：{label}', { name: provider.name, label })), el('br'), el('span', { class: 'muted' }, tx(state.message || ''))),
    needsYou && el('button', { onclick: () => openTab(provider.signIn || provider.home) }, t('去登录')),
  );
}

async function render() {
  const [settings, states, all] = await Promise.all([getSettings(), getAllProviderState(), getManuscripts()]);
  const enabled = allProviders(settings).filter((p) => isChecked(p, states[p.id]));
  const shown = new Set(enabled.map((p) => p.id));
  const list = Object.values(all).filter((m) => shown.has(m.provider));
  const unread = Object.values(all).filter((m) => m.unread);
  for (const m of unread) fresh.add(m.id);
  if (unread.length) send('markRead').catch(() => {});
  const byRecent = (a, b) => (fresh.has(b.id) ? 1 : 0) - (fresh.has(a.id) ? 1 : 0) || (b.changedAt || 0) - (a.changedAt || 0);
  const active = list.filter((m) => m.active).sort(byRecent);
  const done = list.filter((m) => !m.active).sort(byRecent);

  main.replaceChildren();
  refresh.disabled = !enabled.length;
  if (!enabled.length) {
    main.append(
      el('div', { class: 'empty' }, el('p', {}, t('还没有启用任何平台。')), el('p', {}, el('button', { class: 'primary', onclick: () => chrome.runtime.openOptionsPage() }, t('去设置')))),
    );
    footer.textContent = '';
    return;
  }
  for (const provider of enabled) {
    const box = notice(provider, states[provider.id] || {});
    if (box) main.append(box);
  }
  if (!list.length) main.append(el('div', { class: 'empty' }, enabled.some((p) => states[p.id]?.okAt) ? t('没有查到稿件。') : t('还没查到结果，点「立即查询」试试。')));
  if (active.length) main.append(el('div', { class: 'group-title' }, `${t('进行中')} · ${active.length}`), ...active.map(card));
  if (done.length) {
    main.append(el('details', { class: 'done', open: !active.length || done.some((m) => fresh.has(m.id)) }, el('summary', {}, `${t('已结束')} · ${done.length}`), ...done.map(card)));
  }

  const busy = enabled.some((p) => statusOf(states[p.id])[0] === 'busy');
  refresh.textContent = busy ? t('查询中…') : t('立即查询');
  const checked = Math.max(0, ...enabled.map((p) => states[p.id]?.checkedAt || 0));
  const upcoming = enabled.map((p) => states[p.id]?.nextAt || 0).filter((at) => at > Date.now());
  footer.textContent = `${t('上次查询 {time}', { time: clock(checked) })} · ${t('下次 {time}', { time: upcoming.length ? clock(Math.min(...upcoming)) : t('马上') })}`;
}

refresh.addEventListener('click', async () => {
  refresh.disabled = true;
  refresh.textContent = t('查询中…');
  await send('check').catch(() => {});
  refresh.disabled = false;
  render();
});
document.getElementById('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

const language = setLang((await getSettings()).lang);
document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
translatePage();
const tools = document.getElementById('tools');
mountTools(tools, await getSettings());
// 在设置页改了主题或语言，开着的弹窗也跟着变
onDataChange(async () => mountTools(tools, await getSettings()));

// 常用作者信息：在投稿网站上填表时点开弹窗，点一下就复制。记过才显示，开没开着下次还记得
const peopleBox = document.getElementById('people-box');
const drawPeople = peoplePanel(document.getElementById('people'));
async function renderPeople() {
  const count = await drawPeople();
  peopleBox.hidden = !count;
  document.getElementById('people-note').textContent = count ? t('{n} 人 · 点一下复制', { n: count }) : '';
}
try {
  peopleBox.open = localStorage.getItem('litchi-people-open') === '1';
} catch {
  // 记不了开合状态不碍事
}
peopleBox.addEventListener('toggle', () => {
  try {
    localStorage.setItem('litchi-people-open', peopleBox.open ? '1' : '0');
  } catch {
    // 同上
  }
});

onDataChange(render);
onDataChange(renderPeople);
render();
renderPeople();
