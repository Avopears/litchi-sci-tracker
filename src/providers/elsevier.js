// Elsevier「Track your submission」：投稿确认邮件里有一条追踪链接，凭链接里的编号就能查，不用登录。
//   链接  https://track.authorhub.elsevier.com/?uuid=<编号>
//   接口  GET <API><编号> → JSON：
//           PubdNumber（稿件号，如 ABCD-D-26-01234）、ManuscriptTitle、JournalName、JournalAcronym、
//           Status、LatestRevisionNumber、SubmissionDate、LastUpdated（秒）、
//           ReviewSummary { ReviewInvitationsSent, ReviewInvitationsAccepted, ReviewsCompleted }（都是字符串，如 "2+"）
//         查不到时是 404，没有内容
// 接口地址和状态号的含义都取自追踪页自己的脚本：3、23 显示 Under Review，4 显示 Required Reviews Complete，
// 其余一律显示 Review Complete。
// 只覆盖审稿阶段。初审、修改、接收这些要去这本期刊的 Editorial Manager 看（网址是 editorialmanager.com/<期刊代号>/）。

import { changed } from '../core/errors.js';
import { clean, compact, parseDate, plain, sleep } from '../core/util.js';

const API = 'https://tnlkuelk67.execute-api.us-east-1.amazonaws.com/tracker/';
export const TRACK_PAGE = 'https://track.authorhub.elsevier.com/';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const STATUS = { 3: 'Under Review', 23: 'Under Review', 4: 'Required Reviews Complete' };
const PAUSE = 300;
/** 连续这么多次查不到，才认为追踪页真的下线了（一次查不到可能只是接口抽风）。 */
const ENDED_AFTER = 2;
const ENDED = '审稿阶段可能已结束（追踪页已查不到）';

/** 你贴的追踪链接（或单独的编号）→ 编号；认不出返回 null。 */
export function trackId(input) {
  return UUID.exec(String(input || ''))?.[0].toLowerCase() || null;
}

/** 写进日志和提示里的样子。完整的编号等于查看权限，不往日志里写。 */
const short = (uuid) => `${uuid.slice(0, 8)}…`;

function toManuscript(data, uuid) {
  const ref = clean(data.PubdNumber);
  const code = Number(data.Status);
  const reviews = data.ReviewSummary || {};
  const has = (value) => value !== undefined && value !== null && value !== '';
  const progress = has(reviews.ReviewInvitationsAccepted) || has(reviews.ReviewsCompleted) ? `（审稿人已接受 ${clean(reviews.ReviewInvitationsAccepted) || 0}，已审回 ${clean(reviews.ReviewsCompleted) || 0}）` : '';
  const acronym = clean(data.JournalAcronym) || ref.split('-')[0];
  return {
    id: `elsevier:${ref}`,
    journal: plain(data.JournalName) || acronym,
    ref,
    title: plain(data.ManuscriptTitle),
    // 审稿人数也算进状态里：有人交了审稿意见，就是一次值得提醒的变化
    statusText: `${STATUS[code] || 'Review Complete'}${progress}`,
    stage: STATUS[code] === 'Under Review' ? 'review' : 'decision',
    submittedAt: parseDate(Number(data.SubmissionDate)) || undefined,
    updatedAt: parseDate(Number(data.LastUpdated)) || undefined,
    url: `${TRACK_PAGE}?uuid=${uuid}`,
    extra: compact({
      code: Number.isFinite(code) ? code : undefined,
      revision: Number(data.LatestRevisionNumber) || undefined,
      invited: clean(reviews.ReviewInvitationsSent),
      em: /^[A-Za-z0-9_]{2,20}$/.test(acronym) ? `https://www.editorialmanager.com/${acronym.toLowerCase()}/` : undefined,
    }),
  };
}

/**
 * 查一条追踪链接。
 * @returns {Promise<object|null>} 稿件；Elsevier 说没有这条时返回 null。网络问题照常抛出。
 */
export async function lookup(http, uuid) {
  const reply = await http(API + uuid, { headers: { Accept: 'application/json' }, anonymous: true });
  if (reply.status === 404) return null;
  const data = reply.json();
  if (reply.ok && clean(data?.PubdNumber)) return toManuscript(data, uuid);
  // 既不是「没有」也不是认得的回答：别当成稿件没了，免得乱提醒
  throw changed(reply.ok ? 'Elsevier 追踪接口的回答和预想的不一样' : `Elsevier 追踪接口返回了 HTTP ${reply.status}`);
}

const carry = (old) => ({
  id: old.id,
  journal: old.journal,
  ref: old.ref,
  title: old.title,
  statusText: old.statusText,
  stage: old.stage,
  active: old.active,
  submittedAt: old.submittedAt,
  updatedAt: old.updatedAt,
  url: old.url,
  extra: old.extra,
});

/** 追踪页下线了：留着记录，改成提醒你去 Editorial Manager 看结果，点开就是那里。 */
const ended = (old) => ({ ...carry(old), statusText: ENDED, stage: 'decision', active: true, url: old.extra?.em || old.url, extra: { ...old.extra, ended: true } });

/** @param {string[]} tracks 设置里存的追踪编号 */
export function elsevier(tracks) {
  const ids = [...new Set((Array.isArray(tracks) ? tracks : []).map(trackId).filter(Boolean))];
  return {
    id: 'elsevier',
    name: 'Elsevier',
    home: TRACK_PAGE,
    userPages: /(?!)/, // 没有登录这回事
    credentialIds: [],
    optIn: false,
    noLogin: true,
    tracks: ids,
    idle: !ids.length, // 一条链接都没有：没东西可查，不排定时

    async fetchAll(env) {
      if (!ids.length) return { manuscripts: [], complete: true, warnings: [] };
      const known = new Map(env.known.map((m) => [m.id, m]));
      const refs = env.data.refs || {};
      const misses = env.data.misses || {};
      const found = new Map(); // 稿件 id → 这次查到的
      const leftover = new Map(); // 稿件 id → 没查到、沿用旧记录的
      const warnings = [];
      const nextRefs = {};
      const nextMisses = {};
      let failure = null;

      for (const [i, uuid] of ids.entries()) {
        if (i) await sleep(PAUSE);
        if (refs[uuid]) nextRefs[uuid] = refs[uuid];
        let ms;
        try {
          ms = await lookup(env.http, uuid);
        } catch (e) {
          if (e?.kind !== 'network') throw e;
          failure = e;
          if (misses[uuid]) nextMisses[uuid] = misses[uuid];
          continue;
        }
        if (ms) {
          nextRefs[uuid] = ms.id;
          found.set(ms.id, ms);
          continue;
        }
        const old = known.get(refs[uuid]);
        if (!old) {
          warnings.push(`追踪链接 ${short(uuid)} 查不到稿件：可能没贴全，或者这篇的审稿早就结束了`);
          continue;
        }
        nextMisses[uuid] = (misses[uuid] || 0) + 1;
        leftover.set(old.id, old.extra?.ended || nextMisses[uuid] >= ENDED_AFTER ? ended(old) : carry(old));
      }

      // 一条都没查成：按网络问题算，很快会重试
      if (failure && !found.size && !leftover.size) throw failure;
      if (failure) warnings.push(`有的稿件这次没查到：${failure.message}`);
      env.data.refs = nextRefs;
      env.data.misses = nextMisses;
      // 同一篇稿件有两条链接（比如修改稿另发了一条）时，查得到的那条算数
      const manuscripts = [...found.values(), ...[...leftover.values()].filter((m) => !found.has(m.id))];
      env.log(`${manuscripts.length} 篇（追踪链接 ${ids.length} 条）`);
      return { manuscripts, complete: !failure, warnings };
    },
  };
}
