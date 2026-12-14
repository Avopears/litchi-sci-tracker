// IEEE Author Portal（ieee.submission.researchexchange.com）：一个接口列出你在所有 IEEE 期刊的稿件和各自的状态。
//   GET /api/dashboard/2/submissions/_search?…&role=author
//     → { total, hits: [ { code, journal: { name }, actualStage: { data: {
//           editorialReferenceCode（稿件号）, name（标题）, workflowState, state, dateSubmitted, decisionDate, modified } } } ] }
//   没登录：401，没有内容
// 登录走 ieee.org 的统一登录，带人机验证，扩展不代你登录：失效时提醒你自己去登录一次。
// 这里的状态是 Author Portal 给的粗粒度状态。审稿细节在各期刊的 ScholarOne 上，这个版本不读。
// ⚠ 没登录时的 401 核对过；登录后的数据格式是按公开资料写的，还没有用真实账号跑过。

import { changed, signedOut } from '../core/errors.js';
import { clean, compact, parseDate, plain } from '../core/util.js';

const ORIGIN = 'https://ieee.submission.researchexchange.com';
const DASHBOARD = `${ORIGIN}/submission/dashboard`;
const PAGE_SIZE = 100;
const SEARCH = `${ORIGIN}/api/dashboard/2/submissions/_search?${new URLSearchParams([
  ['fields', 'code'],
  ['fields', 'journal.name'],
  ['fields', 'actualStage.data'],
  ['size', String(PAGE_SIZE)],
  ['page', '0'],
  ['role', 'author'],
  ['sort', 'actualStage.data.modified,desc'],
])}`;

/** UNDER_REVIEW 这种写法 → Under review；本来就是正常文字的不动。 */
const words = (value) => {
  const text = plain(value);
  return /^[A-Z0-9_]+$/.test(text) && text.includes('_') ? text.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : text;
};

/** 接口里的一条 → 稿件；还没投出去的草稿返回 null。 */
export function hitToManuscript(hit) {
  const data = hit?.actualStage?.data || {};
  const ref = clean(data.editorialReferenceCode);
  const key = clean(hit?.code) || ref;
  const submittedAt = parseDate(data.dateSubmitted) || undefined;
  if (!key || (!ref && !submittedAt)) return null;
  return {
    id: `ieee:${key}`,
    journal: plain(hit.journal?.name) || 'IEEE',
    ref,
    title: plain(data.name),
    statusText: words(data.workflowState || data.state),
    submittedAt,
    updatedAt: parseDate(data.modified) || undefined,
    url: DASHBOARD,
    extra: compact({ decidedAt: parseDate(data.decisionDate) || undefined }),
  };
}

export default {
  id: 'ieee',
  name: 'IEEE',
  home: DASHBOARD,
  userPages: /^https:\/\/ieee\.submission\.researchexchange\.com\//,
  credentialIds: [],
  optIn: true,
  untested: true,

  async fetchAll(env) {
    const reply = await env.http(SEARCH, { headers: { Accept: 'application/json' } });
    const data = reply.json();
    // 没登录：401，或者被带去了登录页（一页 HTML）
    const sentAway = !data && (new URL(reply.url).origin !== ORIGIN || /^\s*</.test(reply.text));
    if (reply.status === 401 || reply.status === 403 || sentAway) throw signedOut('IEEE Author Portal 的登录已失效，请在 ieee.submission.researchexchange.com 登录一次');
    if (!reply.ok || !Array.isArray(data?.hits)) throw changed(`IEEE Author Portal 的回答和预想的不一样（HTTP ${reply.status}）`);

    const manuscripts = data.hits.map(hitToManuscript).filter(Boolean);
    const more = data.hits.length >= PAGE_SIZE && Number(data.total) > data.hits.length;
    const statuses = [...new Set(manuscripts.map((m) => m.statusText).filter(Boolean))].slice(0, 6);
    env.log(`${manuscripts.length} 篇（接口返回 ${data.hits.length} 条）；状态：${statuses.join('、') || '无'}`);
    return { manuscripts, complete: !more, warnings: more ? [`稿件超过 ${PAGE_SIZE} 篇，只读了最近的 ${PAGE_SIZE} 篇`] : [] };
  },
};
