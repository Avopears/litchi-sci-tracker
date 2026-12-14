import { arrange, nudge, place } from '../core/layout.js';
import { STAGES } from '../core/stage.js';
import { getPeople } from '../core/people.js';
import { getAllProviderState, getManuscripts, getSettings, read } from '../core/store.js';
import { allProviders, isChecked, isEnabled } from '../providers/index.js';
import { setLang, t, tx } from '../core/i18n.js';
import { LOGOS } from './logos.js';
import { accountsPanel } from './accounts.js';
import { ago, clock, day, el, mountTools, onDataChange, saveFile, send, statusOf, translatePage } from './common.js';
import { cardDrag, glide } from './drag.js';
import { peoplePanel } from './people.js';

const $ = (id) => document.getElementById(id);
const toastBox = $('toast');
let toastTimer = 0;

function toast(text) {
  toastBox.textContent = text;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 3500);
}

/** 做一件事，失败了把原因显示出来。 */
async function run(action, done) {
  try {
    const result = await action();
    if (done) toast(typeof done === 'function' ? done(result) : t(done));
    return result;
  } catch (e) {
    toast(tx(e.message || String(e)));
    return undefined;
  }
}

const ACCOUNT_HELP = {
  wiley: 'Wiley 统一登录（wiley.scienceconnect.io）的邮箱和密码。用 Google、ORCID 等方式登录的不用填，登录失效时会提醒你自己登录。',
  mdpi: 'MDPI（auth.mdpi.com）的邮箱和密码。',
  optica: 'Optica 投稿系统 Prism（prism.optica.org）的邮箱和密码。',
  ieee: 'IEEE 账号（IEEE Account）的邮箱和密码，只会填进 IEEE 统一登录页（services10.ieee.org）。',
  aip: '这本期刊投稿网站的用户名和密码。',
  scicloud: '这本期刊在 SciCloud（scicloudcenter.com）上的账号和密码。它的登录放久了会自己失效，建议保存。',
};

let credentials = {};
/** 正在展开填账号的平台。重画时保持展开。 */
const editing = new Set();
/** 顶上三个数字是筛选开关：null 是默认视图（进行中的全列出来，已结束的收起）。 */
let filter = null;
const FILTERS = {
  active: { label: '进行中', match: (m) => m.active },
  revision: { label: '等你修改', match: (m) => m.active && m.stage === 'revision' },
  done: { label: '已结束', match: (m) => !m.active },
};
/** 默认视图里，「已结束」被点开了的平台。重画时保持展开。 */
const openDone = new Set();
/** 没有进行中稿件的平台平时收成一个小标签；这里记着被点开成卡片的。 */
const expanded = new Set();
/** 卡片的排法：存下来的（null 是没排过），和现在页面上实际的两列。 */
let savedLayout = null;
let shownLayout = [[], []];
let knownIds = new Set();
/** 页面上现有的卡片和估的高度：挪完一张，不等重画就能算出新的两列。 */
let shownCards = [];
/** 正在拖卡片。这时不重画，免得把拖到一半的卡片换掉。 */
let sorting = false;
/** 刚挪过，卡片还在滑：滑完再重画。 */
let gliding = 0;
/** 挪过但还没存完的次数。这期间以内存里的排法为准，存储里那份还是旧的。 */
let unsaved = 0;
/** 重画要先读存储，是异步的：后开始的一次读到的更新，先开始的那次就不用画了。 */
let renderTurn = 0;

const UNTESTED = '这个平台还没有用真实稿件验证过，结果不对的话请看「设置」里的运行记录。';

/** 有官方标志的平台用标志（logos.js）；每次画界面时复制一份现成的，不用再读文件。 */
const logoArt = {};
for (const [kind, text] of Object.entries(LOGOS)) {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (svg.nodeName === 'svg') logoArt[kind] = svg;
}
function logo(kind, name) {
  const svg = document.importNode(logoArt[kind], true);
  svg.setAttribute('class', `logo logo-${kind}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', name);
  const title = document.createElementNS(svg.namespaceURI, 'title');
  title.textContent = name;
  svg.prepend(title);
  return svg;
}

/**
 * 没有标志文件的平台用字标：系统字体，按各家的颜色和字形排出来的名字。
 * 只是排版，不是官方的标志。数组的第二段用细一号的字。
 */
const MARKS = {
  wiley: ['WILEY'],
  mdpi: ['MDPI'],
  optica: ['OPTICA'],
  elsevier: ['ELSEVIER'],
  ieee: ['IEEE'],
  springer: ['SPRINGER', 'NATURE'],
  science: ['Science'],
  aip: ['AIP'],
  scicloud: ['Sci', 'Cloud'],
};
function mark(provider) {
  const kind = provider.id.split(':')[0];
  if (logoArt[kind]) return logo(kind, provider.name);
  const [main, rest] = MARKS[kind] || [provider.name];
  return el('span', { class: `mark mark-${MARKS[kind] ? kind : 'plain'}`, title: provider.name }, main, rest && el('i', {}, rest));
}
/** 一个平台下面分好几个投稿站的（AIP、SciCloud）：字标后面跟上是哪本刊。 */
const siteCode = (provider) => (provider.host ? el('span', { class: 'site' }, provider.name.split('·').pop().trim()) : null);

/** 卡片底部的账号一栏：已保存时显示打码的用户名；没保存时收成一行，点开才出现输入框。 */
function accountFoot(credentialId, help) {
  const saved = credentials[credentialId];
  if (saved) {
    return el(
      'div',
      { class: 'foot' },
      t('自动登录'),
      el('span', { class: 'user' }, saved.username),
      el('span', {}, t('{date} 保存', { date: day(saved.savedAt) })),
      el('span', { class: 'spacer' }),
      el('button', { class: 'link', onclick: () => run(() => send('deleteCredential', { id: credentialId }), '已删除保存的账号').then(render) }, t('删除')),
    );
  }
  const toggle = () => {
    if (!editing.delete(credentialId)) editing.add(credentialId);
    document.activeElement?.blur();
    render();
  };
  if (!editing.has(credentialId)) {
    return el('div', { class: 'foot' }, t('自动登录：未设置'), el('span', { class: 'spacer' }), el('button', { class: 'link', onclick: toggle }, t('填账号')));
  }
  const username = el('input', { type: 'text', placeholder: t('账号'), autocomplete: 'off', spellcheck: false });
  const password = el('input', { type: 'password', placeholder: t('密码'), autocomplete: 'new-password' });
  const form = el(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        const ok = await run(() => send('saveCredential', { id: credentialId, username: username.value, password: password.value }).then(() => true), '账号已加密保存在本机');
        if (!ok) return;
        editing.delete(credentialId);
        document.activeElement?.blur();
        render();
      },
    },
    username,
    password,
    el('button', { class: 'primary' }, t('保存')),
    el('button', { type: 'button', onclick: toggle }, t('取消')),
  );
  return el('div', { class: 'foot' }, form, el('p', { class: 'hint' }, t('可选。填了以后登录失效时会自动重新登录。'), help ? t(help) : null));
}

/** Elsevier 卡片底部：已添加的追踪链接（可移除），和添加新链接的输入框。 */
function trackFoot(provider, state, list) {
  const refs = state.data?.refs || {};
  const byId = new Map(list.map((m) => [m.id, m]));
  const rows = provider.tracks.map((uuid) => {
    const ms = byId.get(refs[uuid]);
    const name = ms?.ref || t('链接 {id}…', { id: uuid.slice(0, 8) });
    return el(
      'div',
      { class: 'track' },
      el('span', { class: 'user' }, name),
      el('span', {}, ms ? ms.journal : t('还没查到稿件')),
      el('span', { class: 'spacer' }),
      el('button', { class: 'link', onclick: () => confirm(t('不再追踪 {name}？它的记录会一起删掉。', { name })) && run(() => send('removeTrack', { uuid }), '已移除').then(render) }, t('移除')),
    );
  });
  const input = el('input', { type: 'text', placeholder: t('贴上邮件里的 Track your submission 链接'), autocomplete: 'off', spellcheck: false });
  const form = el(
    'form',
    {
      onsubmit: async (event) => {
        event.preventDefault();
        const added = await run(() => send('addTrack', { input: input.value }), (r) => t('已添加 {ref}', { ref: r.ref }));
        if (!added) return;
        input.value = '';
        input.blur();
        render();
      },
    },
    input,
    el('button', { class: 'primary' }, t('添加')),
  );
  return el(
    'div',
    { class: 'foot tracks' },
    ...rows,
    form,
    el('p', { class: 'hint' }, t('不用登录，每篇稿件一条链接，在投稿确认邮件里。只跟到审稿结束，结果去 Editorial Manager 看。')),
  );
}

const changedText = (ms) => {
  if (!ms.changedAt) return '';
  const when = ago(ms.changedAt);
  return /^\d{4}-/.test(when) ? t('{when} 变化', { when }) : t('{when}变化', { when });
};

/** 一篇稿件一行。点一下打开投稿网站。 */
function manuscriptRow(ms) {
  const stage = STAGES[ms.stage] || STAGES.unknown;
  const status = ms.gone ? t('网站上已经查不到这篇稿件') : `${tx(ms.statusText) || '—'}${ms.extra?.revised ? t('（修改稿）') : ''}`;
  const facts = [ms.journal, ms.ref, ms.extra?.revision ? t('第 {n} 次修改稿', { n: ms.extra.revision }) : '', ms.submittedAt ? t('{date} 投稿', { date: day(ms.submittedAt) }) : '', ms.extra?.role === 'co-author' ? t('共同作者') : '']
    .filter(Boolean)
    .join(' · ');
  return el(
    'a',
    { class: `ms-row${ms.active ? '' : ' done'}`, href: ms.url || null, target: '_blank', rel: 'noreferrer', title: t('打开投稿网站') },
    el('span', { class: 'what' }, el('div', { class: 'title' }, ms.title || t('（没有标题）')), el('div', { class: `status st ${ms.stage}` }, status), el('div', { class: 'facts' }, facts)),
    el('span', { class: 'side' }, el('span', { class: `chip ${ms.stage}` }, t(stage.label)), el('span', { class: 'when', title: t('状态上次变化的时间') }, changedText(ms))),
  );
}

const byChange = (a, b) => (b.changedAt || 0) - (a.changedAt || 0);
/** 已结束的按投稿时间排：它们的状态不会再变，「什么时候投的」比「什么时候记下的」有用。 */
const bySubmission = (a, b) => (b.submittedAt || b.changedAt || 0) - (a.submittedAt || a.changedAt || 0);

/**
 * 一个平台名下的稿件。默认：进行中的全列出来，已结束的收成一行，点开才看。
 * 选了筛选时只列符合的，不收起。
 */
function manuscriptList(provider, list, state) {
  if (!list.length && provider.tracks && !provider.tracks.length) return el('p', { class: 'note' }, t('还没有添加稿件。把投稿确认邮件里的追踪链接贴到下面，就能在这里看到审稿进度。'));
  if (!list.length) return el('p', { class: 'note' }, state.okAt ? t('这个平台上没有查到稿件。') : t('还没有查到结果。'));
  const active = list.filter((m) => m.active).sort(byChange);
  const done = list.filter((m) => !m.active).sort(bySubmission);
  const count = el('div', { class: 'ms-count' }, el('span', {}, `${t('进行中')} `, el('b', {}, String(active.length))), el('span', {}, `${t('已结束')} `, el('b', {}, String(done.length))));
  if (filter) {
    const rows = filter === 'done' ? done : active.filter(FILTERS[filter].match);
    return el('div', { class: 'ms-list flat' }, count, ...rows.map(manuscriptRow));
  }
  const folded =
    done.length > 0 &&
    el(
      'details',
      {
        class: 'ms-done',
        open: openDone.has(provider.id),
        ontoggle: (event) => (event.target.open ? openDone.add(provider.id) : openDone.delete(provider.id)),
      },
      el('summary', {}, t('已结束 {n} 篇', { n: done.length }), el('span', { class: 'muted' }, summaryOf(done))),
      ...done.map(manuscriptRow),
    );
  return el('div', { class: 'ms-list' }, count, ...active.map(manuscriptRow), !active.length && el('p', { class: 'note quiet' }, t('没有进行中的稿件。')), folded);
}

/** 收起时也能看出里面是什么：「拒稿 5 · 已发表 1」。 */
function summaryOf(done) {
  const counts = new Map();
  for (const m of done) counts.set(m.stage, (counts.get(m.stage) || 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([stage, n]) => `${t((STAGES[stage] || STAGES.unknown).label)} ${n}`)
    .join(' · ');
}

/** 没什么可看的平台：没启用，或者启用了但没有进行中的稿件、也没出问题。 */
function isQuiet(provider, state, list) {
  if (!isEnabled(provider, state)) return true;
  if (editing.has(provider.credentialIds[0]) || list.some((m) => m.active)) return false;
  if (provider.idle) return true;
  const resting = state.status === 'ok' || (provider.briefSession && state.status === 'signed-out');
  return !(state.status && !resting) && !(state.warnings || []).length;
}

/** 收起来的样子：一个小标签，点一下展开成卡片。 */
function quietChip(provider, state, list) {
  const enabled = isEnabled(provider, state);
  const text = !enabled ? t('未启用') : provider.idle ? t('未添加稿件') : list.length ? t('已结束 {n} 篇', { n: list.length }) : statusOf(state)[0] === 'busy' ? t('查询中…') : state.okAt ? t('没有稿件') : t('还没查过');
  const open = () => {
    expanded.add(provider.id);
    render();
  };
  return el('button', { class: `quiet-chip${enabled ? '' : ' off'}`, title: t('点开看详情和设置'), onclick: open }, mark(provider), siteCode(provider), el('span', { class: 'muted' }, text));
}

function providerCard(provider, state, list, foldable = false) {
  const enabled = isEnabled(provider, state);
  const [tone, label] = !enabled ? ['idle', t('未启用')] : provider.idle ? ['idle', t('还没有添加稿件')] : statusOf(state);
  const isSite = !!provider.host;
  const credentialId = provider.credentialIds[0];
  const failed = enabled && state.status && state.status !== 'ok';
  const needsYou = state.status === 'signed-out' || state.status === 'rejected';
  const messages = [
    failed && el('div', { class: `message${provider.briefSession && state.status === 'signed-out' ? ' quiet' : tone === 'warn' ? ' warn' : ''}` }, tx(state.message), needsYou ? ' ' : null, needsYou ? el('a', { href: provider.signIn || provider.home, target: '_blank', rel: 'noreferrer' }, t('打开登录页')) : null),
    ...(enabled ? state.warnings || [] : []).map((warning) => el('div', { class: 'message warn' }, tx(warning))),
    // 连着两次以上连不上：多半不是网站临时抽风，给个去处
    enabled && provider.untested && el('div', { class: 'message quiet' }, t(UNTESTED)),
    enabled && state.status === 'network' && (state.fails || 0) >= 2 && el('div', { class: 'message quiet' }, t('浏览器里打开这个网站也一直转圈吗？'), el('button', { class: 'link', onclick: openNetHelp }, t('可能是网络丢大包，看怎么办'))),
  ].filter(Boolean);
  return el(
    'div',
    { class: `card provider${enabled ? '' : ' off'}`, 'data-id': provider.id },
    el(
      'div',
      { class: 'head' },
      el('button', { class: 'grip', title: t('按住拖动，调整卡片的位置；选中后也可以按方向键'), 'aria-label': t('调整 {name} 的位置', { name: provider.name }) }),
      el(
        'div',
        { class: 'who' },
        el('h3', {}, mark(provider), siteCode(provider), isSite ? el('span', { class: 'muted' }, provider.host) : null),
        el('div', { class: 'state' }, el('span', { class: `dot ${tone}` }), el('span', { class: 'label' }, label), enabled && !provider.idle && state.nextAt > Date.now() ? ` · ${t('下次 {time}', { time: clock(state.nextAt) })}` : null),
      ),
      foldable && el('button', { class: 'link', onclick: () => (expanded.delete(provider.id), render()) }, t('收起')),
      enabled && !provider.idle && el('button', { onclick: () => run(() => send('check', { id: provider.id })) }, t('现在查')),
      isSite
        ? el('button', { onclick: () => confirm(t('移除 {host}？它的稿件记录和保存的账号会一起删掉。', { host: provider.host })) && run(() => send('removeSite', { host: provider.host }), '已移除').then(render) }, t('移除'))
        : el(
            'label',
            { class: 'switch', title: enabled ? t('停用这个平台') : t('启用这个平台') },
            el('input', { type: 'checkbox', checked: enabled, onchange: (event) => run(() => send('setEnabled', { id: provider.id, enabled: event.target.checked })).then(render) }),
          ),
    ),
    messages.length ? el('div', { class: 'messages' }, ...messages) : null,
    enabled ? manuscriptList(provider, list, state) : el('p', { class: 'note' }, provider.noLogin ? t('启用后会按你添加的追踪链接去查。') : `${t('启用后会用你浏览器里已有的登录去查这个平台上的稿件。')}${provider.untested ? t(UNTESTED) : ''}`),
    enabled &&
      (provider.noLogin
        ? trackFoot(provider, state, list)
        : credentialId
          ? accountFoot(credentialId, ACCOUNT_HELP[provider.id.split(':')[0]] || '')
          : el('div', { class: 'foot' }, t('用你浏览器里已有的登录去查，不保存账号。登录失效时会提醒你，去网站登录一次就恢复。'))),
  );
}

/** 页面顶上的三个数。点一下只看那一类，再点一下恢复。 */
function stats(list) {
  return Object.entries(FILTERS).map(([key, { label, match }]) => {
    const count = list.filter(match).length;
    return el(
      'button',
      {
        class: `stat${key === 'revision' && count ? ' hot' : ''}${filter === key ? ' on' : ''}`,
        'aria-pressed': String(filter === key),
        title: filter === key ? t('恢复默认视图') : t('只看{label}的稿件', { label: t(label) }),
        onclick: () => {
          filter = filter === key ? null : key;
          render();
        },
      },
      el('b', {}, String(count)),
      el('span', {}, t(label)),
    );
  });
}

/** 选了筛选时，平台卡片上面的一行说明。 */
function filterBar(list) {
  if (!filter) return [];
  const { label, match } = FILTERS[filter];
  const count = list.filter(match).length;
  return [
    el('span', {}, t('只看'), el('b', {}, t('「{label}」', { label: t(label) })), count ? t('，共 {n} 篇。没有这类稿件的平台暂时不显示。', { n: count }) : t('：现在没有这类稿件。')),
    el('button', { class: 'link', onclick: () => ((filter = null), render()) }, t('显示全部')),
  ];
}

/** 正在填账号时不重画，免得把打了一半的字冲掉。 */
const typing = () => {
  const focused = document.activeElement;
  return !!focused && focused.tagName === 'INPUT' && !!focused.closest('#providers') && focused.type !== 'checkbox';
};

async function render() {
  const turn = ++renderTurn;
  const [settings, states, lines, all] = await Promise.all([getSettings(), getAllProviderState(), read('log', []), getManuscripts()]);
  const accounts = await send('credentials').catch(() => ({}));
  if (turn !== renderTurn) return;
  credentials = accounts;
  const providers = allProviders(settings);
  const enabled = providers.filter((p) => isEnabled(p, states[p.id]));
  const shown = new Set(enabled.map((p) => p.id));
  const visible = Object.values(all).filter((m) => shown.has(m.provider));
  if (!typing() && !sorting && !gliding) {
    const byProvider = {};
    for (const m of Object.values(all)) (byProvider[m.provider] ||= []).push(m);
    // 两列各自往下排（不按行对齐，高矮不一的卡片之间就不会留空）。
    // 没排过时每张卡片放进当前较矮的一列，高度按要显示的行数估；你拖过之后照你排的来（core/layout.js）。
    // 没有进行中稿件的平台不占卡片，收成下面一排小标签，点开才展开。
    const columns = [el('div', { class: 'col' }), el('div', { class: 'col' })];
    const cards = [];
    const chips = [];
    for (const provider of providers) {
      const list = byProvider[provider.id] || [];
      const on = shown.has(provider.id);
      const rows = on ? list.filter(filter ? FILTERS[filter].match : (m) => m.active).length : 0;
      if (filter && !rows) continue;
      const state = states[provider.id] || {};
      const quiet = !filter && isQuiet(provider, state, list);
      if (quiet && !expanded.has(provider.id)) {
        chips.push(quietChip(provider, state, list));
        continue;
      }
      const foot = on && provider.noLogin ? 2 + provider.tracks.length * 0.5 : on ? 1 : 0;
      const weight = 2 + rows * 2 + foot + (on && state.status && state.status !== 'ok' ? 1 : 0) + (on ? (state.warnings || []).length : 0);
      cards.push({ id: provider.id, weight, node: providerCard(provider, state, list, quiet) });
    }
    if (!unsaved) savedLayout = settings.cardLayout;
    knownIds = new Set(providers.map((p) => p.id));
    shownCards = cards.map(({ id, weight }) => ({ id, weight }));
    shownLayout = arrange(cards, savedLayout);
    const gripOn = document.activeElement?.matches?.('#providers .grip') ? document.activeElement.closest('.provider').dataset.id : null;
    const nodes = new Map(cards.map((card) => [card.id, card.node]));
    shownLayout.forEach((ids, side) => columns[side].append(...ids.map((id) => nodes.get(id))));
    $('providers').replaceChildren(...(cards.length || filter ? columns : [el('p', { class: 'note' }, t('现在没有进行中的稿件。'))]));
    $('providers').classList.toggle('single', cards.length < 2);
    // 用方向键挪卡片时焦点在把手上；卡片是重新画的，把焦点放回新的把手，才能接着按
    if (gripOn) [...document.querySelectorAll('#providers .provider')].find((card) => card.dataset.id === gripOn)?.querySelector('.grip')?.focus();
    $('reset-layout').hidden = !savedLayout;
    $('quiet').replaceChildren(...(chips.length ? [el('span', { class: 'quiet-label' }, cards.length ? t('没有进行中稿件的平台') : t('平台')), ...chips] : []));
    $('quiet').hidden = !chips.length;
  }
  $('stats').replaceChildren(...stats(visible));
  $('filter-bar').replaceChildren(...filterBar(visible));
  $('filter-bar').hidden = !filter;
  const checked = providers.filter((p) => isChecked(p, states[p.id]));
  const busy = checked.some((p) => statusOf(states[p.id])[0] === 'busy');
  $('check-all').disabled = busy || !checked.length;
  $('check-all').textContent = busy ? t('查询中…') : t('全部查一遍');
  const lastCheck = Math.max(0, ...checked.map((p) => states[p.id]?.checkedAt || 0));
  $('last-check').textContent = lastCheck ? t('{when}查询过', { when: ago(lastCheck) }) : '';
  $('interval').value = String(settings.intervalMin);
  $('notify').checked = settings.notify;
  mountTools($('tools'), settings, { withSize: true });
  $('log').replaceChildren(
    ...lines
      .slice(-120)
      .reverse()
      .map((line) => el('div', { class: `line ${line.level}` }, el('span', {}, clock(line.t)), el('span', { title: line.source }, line.source), el('span', {}, tx(line.message)))),
  );
  if (!lines.length) $('log').textContent = t('还没有记录。');
  $('log-note').textContent = lines.length ? t('{n} 条 · 最近一条 {when}', { n: Math.min(lines.length, 120), when: ago(lines.at(-1).t) }) : '';
  drawAccounts();
  drawPeople();
}

/**
 * 卡片换了位置。马上照新的排法摆好（连着按方向键时，下一下就从新位置算起），再去存；
 * 存的是异步的，这期间重画也用内存里这份，卡片不会闪回原处。只记这台电脑上现有的平台。
 */
async function moveCard(id, side, index) {
  const next = place(savedLayout, shownLayout, id, side, index).map((ids) => ids.filter((other) => knownIds.has(other)));
  savedLayout = next;
  shownLayout = arrange(shownCards, next);
  const box = $('providers');
  const columns = [...box.querySelectorAll(':scope > .col')];
  const nodes = new Map([...box.querySelectorAll('.provider')].map((card) => [card.dataset.id, card]));
  // 拖过来的已经在位置上了，不用动；用方向键挪的在这里滑过去
  const onPage = columns.map((col) => [...col.children].map((card) => card.dataset.id));
  if (JSON.stringify(onPage) !== JSON.stringify(shownLayout)) {
    const focused = document.activeElement;
    glide([...nodes.values()], () => shownLayout.forEach((ids, at) => columns[at]?.replaceChildren(...ids.map((other) => nodes.get(other)).filter(Boolean))));
    if (focused !== document.activeElement && focused?.isConnected) focused.focus(); // 挪动会让把手丢掉焦点
  }
  $('reset-layout').hidden = false;
  clearTimeout(gliding);
  gliding = setTimeout(() => {
    gliding = 0;
    render();
  }, 200);

  unsaved++;
  try {
    await send('settings', { patch: { cardLayout: next } });
  } catch (e) {
    toast(tx(e.message || String(e)));
  }
  // 没存上的话，这次重画读回存储里原来的排法，页面和实际存的保持一致
  if (!--unsaved) render();
}

cardDrag($('providers'), {
  onState: (active) => {
    sorting = active;
    if (!active) render();
  },
  onDrop: moveCard,
  onNudge: (id, key) => {
    const to = nudge(shownLayout, id, key);
    if (to) moveCard(id, to.side, to.index);
  },
});
$('reset-layout').addEventListener('click', () => !unsaved && run(() => send('settings', { patch: { cardLayout: null } }), '已恢复自动排列').then(render));

$('add-site').addEventListener('submit', async (event) => {
  event.preventDefault();
  const added = await run(() => send('addSite', { input: $('site-input').value }), (r) => t('已添加 {host}，正在查第一次', { host: r.host }));
  if (added) {
    expanded.add(added.id);
    $('site-input').value = '';
    $('site-input').blur();
    goTo('main'); // 新加的期刊网站在稿件那一页
    render();
  }
});
function openNetHelp() {
  const help = $('net-help');
  goTo('settings');
  help.open = true;
  help.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    await run(() => navigator.clipboard.writeText(button.previousElementSibling.textContent), '已复制，贴到管理员终端里运行');
  });
}

// 三页：稿件（默认）、账号和作者（#info）、设置（#settings）。同一个网页里换着显示，页头的标签是普通链接，
// 所以浏览器的后退键、刷新都认得现在在哪一页
const VIEWS = { '#info': 'info', '#settings': 'settings' };
function showView() {
  const view = VIEWS[location.hash] || 'main';
  for (const tab of document.querySelectorAll('#tabs a')) tab.toggleAttribute('aria-current', tab.dataset.view === view);
  if (document.body.dataset.view === view) return;
  document.body.dataset.view = view;
  scrollTo(0, 0);
  // 新的一页淡入。动画播完就把记号摘掉：拖卡片时卡片是按窗口定位的，外面不能留着变形
  const page = $(`view-${view}`);
  page.classList.add('entering');
  page.addEventListener('animationend', () => page.classList.remove('entering'), { once: true });
  setTimeout(() => page.classList.remove('entering'), 400);
}
/** 换到某一页（给别处的按钮用）。 */
function goTo(view) {
  location.hash = view === 'main' ? '' : view;
  showView();
}
addEventListener('hashchange', showView);
showView();

$('check-all').addEventListener('click', () => run(() => send('check')));
$('interval').addEventListener('change', (event) => run(() => send('settings', { patch: { intervalMin: Number(event.target.value) } }), '已保存'));
$('notify').addEventListener('change', (event) => run(() => send('settings', { patch: { notify: event.target.checked } }), '已保存'));

$('export').addEventListener('click', async () => {
  const [settings, states, manuscripts, people] = await Promise.all([getSettings(), getAllProviderState(), getManuscripts(), getPeople()]);
  const backup = {
    app: 'litchi',
    version: chrome.runtime.getManifest().version,
    exportedAt: new Date().toISOString(),
    settings,
    enabled: Object.fromEntries(allProviders(settings).map((p) => [p.id, isEnabled(p, states[p.id])])),
    manuscripts,
    people,
  };
  saveFile(`litchi-backup-${day(Date.now())}.json`, JSON.stringify(backup, null, 2), 'application/json');
});
$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  await run(
    async () => send('restore', { backup: JSON.parse(await file.text()) }),
    (r) => t('已恢复，补回 {n} 篇稿件记录', { n: r.count }) + (r.people ? t('、{n} 条作者信息', { n: r.people }) : ''),
  );
  render();
});
$('wipe').addEventListener('click', async () => {
  if (!confirm(t('清空所有数据？稿件记录、设置、保存的账号和常用作者信息都会删掉，不能恢复。'))) return;
  await run(() => send('wipe'), '已清空');
  render();
});

// 语言：先定下来再画。切换时整页重新载入，静态文字和动态文字一起换。
const language = setLang((await getSettings()).lang);
document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
translatePage();
mountTools($('tools'), await getSettings(), { withSize: true });
// 这两块自己管自己的表单，要等语言定下来再画
const drawAccounts = accountsPanel($('accounts'), { say: toast });
const drawPeople = peoplePanel($('people'), { editable: true, say: toast });

onDataChange(render);
render();
