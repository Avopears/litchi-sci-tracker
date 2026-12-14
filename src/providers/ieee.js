// IEEE Publishing Portal（publishingportal.ieee.org）：IEEE 给作者的统一入口，一个接口列出你在所有 IEEE 期刊的稿件。
// 门户是一个单页应用，稿件不在网页里，是页面向它的后台（ChronosHub）要来的：
//   GET publishingportal.ieee.org/app/dashboard
//     → 网页里 <div id="app" data-customer="IEEE" data-user="你的用户编号" …>；没登录时被带到 /app/login，data-user 是空的
//   GET api-platform-prod.chronoshub.io/integration/s1/manuscriptSummary?userId=…&s1Profile=ieee&profileId=ieee
//     请求头 Authorization: Bearer <令牌>
//     → [ { documentId, documentNo（稿件号）, manuscriptTitle, journalName, status, subStatus,
//           createdDate, submittedDate, decisionDate, dueDate, … } ]
// 登录凭证不是自动带上的 Cookie：页面把令牌放在名叫 platform_token 的 Cookie 里，每次请求再抄进请求头。
// 令牌用完就扔，不保存。它会过期，页面开着才会续：过期了就悄悄开一个后台标签页，打开门户的登录入口
// （/app/login）。它会去 IEEE 的统一登录（services10.ieee.org）走一圈：那边还登录着就直接带着新令牌回来；
// 那边也退出了，就停在邮箱加密码的表单上，保存了账号就在那里填，没保存就提醒你自己登录。
// 不能打开 /app/dashboard：令牌过期而门户自己还记着你的时候，它停在门户的页面上，要人点一下才去登录。
// 地址、登录方式、字段名都是从门户自己的页面脚本里读的；稿件列表用真实账号跑过。⚠ 标签页续登和自动登录还没有。

import { changed, signedOut } from '../core/errors.js';
import { clean, compact, DAY, parseDate, plain } from '../core/util.js';

const ORIGIN = 'https://publishingportal.ieee.org';
const DASHBOARD = `${ORIGIN}/app/dashboard`;
/** 门户的登录入口：打开就去统一登录，不用再点。 */
const LOGIN = `${ORIGIN}/app/login`;
const API = 'https://api-platform-prod.chronoshub.io';
/** IEEE 统一登录的网站：只有这里可以填保存的账号。 */
const SSO = 'https://services10.ieee.org';
const SIGN_IN = 'IEEE Publishing Portal 的登录已失效，请在 publishingportal.ieee.org 登录一次';
/** 令牌是一串 JWT：只有长得像才往请求头里放。 */
const TOKEN_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]+$/;

/** 网页里 <… id="app" data-…> 这个标签上的一个属性；没有这个标签返回 null。 */
function appAttribute(html, name) {
  const tag = /<[a-z]+\b[^>]*\bid\s*=\s*["']app["'][^>]*>/i.exec(html || '');
  if (!tag) return null;
  const found = new RegExp(`\\bdata-${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag[0]);
  return clean(found ? found[1] ?? found[2] : '');
}

/** 令牌还能用多少毫秒；看不出来返回 null。 */
function tokenLife(token, now = Date.now()) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const exp = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).exp;
    return typeof exp === 'number' ? exp * 1000 - now : null;
  } catch {
    return null;
  }
}

/** 门户的日期：一般是标准写法；也可能是 日/月/年 或 月/日/年，第一个数大于 12 时只能是日。 */
function portalDate(value) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(clean(value));
  if (!m) return parseDate(value) || undefined;
  const [day, month] = +m[1] > 12 ? [+m[1], +m[2]] : [+m[2], +m[1]];
  const t = new Date(+m[3], month - 1, day, +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  return Number.isNaN(t) ? undefined : t;
}

const latest = (...times) => {
  const known = times.filter((t) => typeof t === 'number');
  return known.length ? Math.max(...known) : undefined;
};

/** 接口里的一条 → 稿件；还没投出去的草稿返回 null。 */
export function summaryToManuscript(item) {
  if (!item || typeof item !== 'object') return null;
  const status = plain(item.status);
  const sub = plain(item.subStatus);
  const ref = clean(item.documentNo);
  const key = clean(item.documentId) || clean(item.externalId) || ref;
  const submittedAt = portalDate(item.submittedDate);
  // 草稿、还没拿到稿件号的：不算
  if (!key || /^(draft|incomplete)/i.test(status) || (!ref && !submittedAt)) return null;

  // 和门户页面上的两处归类一致：拒稿但允许重投；投出去以后系统还在处理
  const resubmit = /^rejected$/i.test(status) && /^rejected with resubmit$/i.test(sub);
  const processing = /^submission postprocessing$/i.test(sub);
  const decidedAt = portalDate(item.decisionDate) || portalDate(item.revisionRequestedDate) || portalDate(item.resubmissionRequestedDate);
  return {
    id: `ieee:${key}`,
    journal: plain(item.journalName) || 'IEEE',
    ref,
    title: plain(item.manuscriptTitle),
    statusText: resubmit ? 'Resubmission Offered' : status || sub,
    stageHint: resubmit ? 'revision' : processing ? 'submitted' : undefined,
    submittedAt,
    updatedAt: latest(portalDate(item.lastUpdatedDate), decidedAt, submittedAt),
    url: DASHBOARD,
    extra: compact({
      detail: sub && sub.toLowerCase() !== status.toLowerCase() && !resubmit ? sub : undefined,
      decidedAt,
      dueAt: portalDate(item.dueDate) || portalDate(item.resubmissionDueDate) || portalDate(item.revisionDueDate),
    }),
  };
}

/**
 * 现在的登录：门户的网页上有用户编号，Cookie 里的令牌还能用，两样都在才算。
 * 没登录、令牌没有或过期了返回 null；网页认不出来报「改版」。
 */
async function currentSession(env) {
  const page = await env.http(DASHBOARD, { headers: { Accept: 'text/html' } });
  if (page.status === 401 || page.status === 403) return null;
  const userId = appAttribute(page.text, 'user');
  if (!page.ok || userId === null) throw changed(`IEEE Publishing Portal 的网页和预想的不一样（HTTP ${page.status}）`);
  if (!userId || /\/app\/login\b/.test(new URL(page.url).pathname)) return null;

  let token = '';
  try {
    token = decodeURIComponent((await env.cookie(`${ORIGIN}/`, 'platform_token')) || '');
  } catch {
    // 解不开的值当作没有
  }
  if (!TOKEN_SHAPE.test(token)) return null;
  const life = tokenLife(token);
  if (life !== null && life < 30000) return null;
  return { userId, profile: (appAttribute(page.text, 'customer') || 'ieee').toLowerCase(), token, life };
}

export default {
  id: 'ieee',
  name: 'IEEE',
  home: DASHBOARD,
  signIn: LOGIN,
  userPages: /^https:\/\/publishingportal\.ieee\.org\//,
  credentialIds: ['ieee'],
  optIn: true,

  async fetchAll(env) {
    // 1. 登录还在不在；不在就开后台标签页走一遍门户的登录入口，要填表时用保存的账号
    let session = await currentSession(env);
    // 没保存账号时，续不上的标签页一天只开一次：它会白白开着几十秒
    if (!session && (env.canFill || Date.now() - (env.data.tabAt || 0) > DAY)) {
      env.log('登录凭证过期了，开后台标签页打开门户的登录入口');
      const renewed = await env.renewInTab({ url: LOGIN, probe: async () => !!(await currentSession(env)), fill: SSO, timeout: 40000 });
      env.data.tabAt = renewed ? 0 : Date.now();
      if (renewed) session = await currentSession(env);
    }
    if (!session) throw signedOut(SIGN_IN);
    env.data.tabAt = 0;
    const { userId, profile, token, life } = session;

    // 2. 稿件列表。令牌只发给门户自己的后台，不带别的 Cookie
    const query = new URLSearchParams({ userId, s1Profile: profile, profileId: profile });
    const reply = await env.http(`${API}/integration/s1/manuscriptSummary?${query}`, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, anonymous: true });
    if (reply.status === 401 || reply.status === 403) throw signedOut(SIGN_IN);
    const list = reply.ok && !clean(reply.text) ? [] : reply.json();
    if (!reply.ok || !Array.isArray(list)) throw changed(`IEEE Publishing Portal 的回答和预想的不一样（HTTP ${reply.status}）`);

    const manuscripts = [];
    const seen = new Set();
    for (const item of list) {
      const ms = summaryToManuscript(item);
      if (!ms || seen.has(ms.id)) continue;
      seen.add(ms.id);
      manuscripts.push(ms);
    }
    const statuses = [...new Set(manuscripts.map((m) => m.statusText).filter(Boolean))].slice(0, 6);
    env.log(`${manuscripts.length} 篇（接口返回 ${list.length} 条）；状态：${statuses.join('、') || '无'}`);
    if (life !== null) env.log(`登录凭证还能用 ${Math.round(life / 60000)} 分钟`);
    return { manuscripts, complete: true, warnings: [] };
  },
};
