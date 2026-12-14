// Wiley 作者看板 authors.wiley.com/dashboard。
//   GET /dashboard/api/v1/auth/session → {"isAuthenticated": true|false}
//   GET /dashboard/api/v2/cards        → {"content": [卡片…], "journalInfoList": [{journalId, publicationName}…]}
//       没登录时这个接口会被转到 /dashboard/error（返回的是 HTML）
//   GET /dashboard/api/v1/auth/login?returnUrl=…  转去统一登录 wiley.scienceconnect.io，登录后再转回来
// 登录失效时分两步恢复：先在后台走一遍登录跳转（统一登录还记得你时这一步就够了）；
// 不行再开一个最小化窗口，由页面脚本用你保存的账号填表，最多 45 秒，到时一定关掉。

import { changed, signedOut } from '../core/errors.js';
import { clean, compact, parseDate } from '../core/util.js';

const DASHBOARD = 'https://authors.wiley.com/dashboard';
const SESSION = `${DASHBOARD}/api/v1/auth/session`;
const CARDS = `${DASHBOARD}/api/v2/cards`;
const LOGIN = `${DASHBOARD}/api/v1/auth/login?returnUrl=%2Fdashboard`;
const JSON_ONLY = { Accept: 'application/json' };
/** 登录后的看板页面（不含错误页和接口地址）。 */
const SIGNED_IN_PAGE = /^https:\/\/authors\.wiley\.com\/dashboard(?:$|[/?#])(?!error|api)/;

const dateOf = (card, label) => {
  const entry = (card.dates || []).find((d) => clean(d?.label).toLowerCase() === label);
  const value = (entry?.dateValue?.variables || []).find((v) => /date/i.test(v?.type || ''))?.value;
  return parseDate(value);
};

/** 卡片上的链接指向各期刊实际用的投稿系统（Research Exchange、ScholarOne 等）。只收 https 网址。 */
const safeLink = (link) => (/^https:\/\/[\w.-]+\//.test(link || '') ? link : DASHBOARD);

/** 一张卡片 → 稿件；草稿返回 null。 */
export function cardToManuscript(card, journals = {}) {
  const status = clean(card?.cardState?.name);
  if (!card?.submissionId || /^draft$/i.test(status)) return null;
  const coarse = card.cardState?.status || '';
  const revisedAt = dateOf(card, 'revised');
  // 状态是 Submitted 而卡片上有 Revised 日期：交上去的是修改稿，正在等编辑处理
  const revisedRound = !!revisedAt && /^submitted$/i.test(status);
  const updated = Math.max(revisedAt || 0, dateOf(card, 'updated') || 0, parseDate(card.modifiedAt) || 0) || undefined;
  return {
    id: `wiley:${card.submissionId}`, // 稿件号可能晚于卡片出现，用不变的 submissionId 作键
    journal: journals[card.journalId] || 'Wiley',
    ref: card.manuscriptId || '',
    title: card.title?.text || '',
    statusText: status,
    stage: revisedRound ? 'editor' : undefined,
    // 来源是 Author Services 的卡片，是录用之后的出版流程
    stageHint: card.sourceSystem === 'AS' ? 'production' : undefined,
    // cardState.status 说的是卡片上「这一步」的状态，不是稿件的：
    //   InProgress  这一步正在进行（如 Editor Assignment in Progress）
    //   Finished    这一步做完了（如 Submitted：已经送到编辑部），稿件还在流程里
    //   Closed      稿件到头了（如 Rejected）
    // 所以只有 Closed 能断定不再进行，其余的看状态文字。
    active: coarse === 'Closed' ? false : undefined,
    submittedAt: dateOf(card, 'submitted') || undefined,
    updatedAt: updated,
    url: safeLink((card.title?.variables || []).find((v) => v?.type === 'link')?.value),
    extra: compact({ source: card.sourceSystem || '', coarse, revised: revisedRound || undefined }),
  };
}

/** cards 接口的返回 → 稿件列表。 */
export function cardsToManuscripts(payload) {
  const journals = Object.fromEntries((payload.journalInfoList || []).map((j) => [j.journalId, j.publicationName]));
  return (payload.content || []).map((card) => cardToManuscript(card, journals)).filter(Boolean);
}

async function isSignedIn(env) {
  const reply = await env.http(SESSION, { headers: JSON_ONLY });
  return reply.json()?.isAuthenticated === true;
}

/** 读一次卡片；没登录返回 null。接口异常、但会话明明有效时，报「改版」而不是「没登录」。 */
async function loadCards(env) {
  const reply = await env.http(CARDS, { headers: JSON_ONLY });
  const payload = reply.json();
  if (reply.ok && Array.isArray(payload?.content)) return { reply, payload };
  if (!(await isSignedIn(env))) return null;
  throw changed(`Wiley 的稿件接口返回了没见过的内容（HTTP ${reply.status}）`);
}

export default {
  id: 'wiley',
  name: 'Wiley',
  home: DASHBOARD,
  /** 你自己打开这些页面时，说明刚登录过，值得马上再查一次。 */
  userPages: SIGNED_IN_PAGE,
  credentialIds: ['wiley'],
  /** 要你在设置里打开才会查。 */
  optIn: true,

  async fetchAll(env) {
    let got = await loadCards(env);
    if (!got) {
      env.log('登录已失效，先在后台续登');
      await env.http(LOGIN, { retries: 0 }).catch(() => null);
      got = await loadCards(env);
      if (got) env.log('后台续登成功，没有打开窗口');
    }
    if (!got) {
      const renewed = await env.renewInTab({
        url: LOGIN,
        done: (tabUrl) => SIGNED_IN_PAGE.test(tabUrl || ''),
        probe: () => isSignedIn(env),
        fill: 'https://wiley.scienceconnect.io',
      });
      if (renewed) got = await loadCards(env);
    }
    if (!got) throw signedOut('Wiley 的登录已失效，请在 authors.wiley.com 登录一次');

    const { reply, payload } = got;
    const manuscripts = cardsToManuscripts(payload);
    env.log(`${manuscripts.length} 篇（共 ${payload.content.length} 张卡片，草稿不计）`);
    // 206、affectedSystem、errorMessage：某个来源系统没响应，这次的列表不全
    const trouble = [].concat(payload.affectedSystem || []).filter(Boolean).join('、') || payload.errorMessage || (reply.status === 206 ? 'HTTP 206' : '');
    return {
      manuscripts,
      complete: !trouble,
      warnings: trouble ? [`Wiley 有一部分稿件这次没取到（${trouble}）`] : [],
    };
  },
};
