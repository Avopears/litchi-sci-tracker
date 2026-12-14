// 把一次查询的结果并进已有记录，算出变化。纯函数，不碰存储。

import { FINAL, resolveStage } from './stage.js';
import { clean, compact, DAY } from './util.js';

const HISTORY_LIMIT = 50;
/** 连续这么多次完整查询都没出现，才认为稿件从网站上消失了（撤稿、被移除）。 */
export const GONE_AFTER = 3;
/** 第一次见到的稿件，投稿时间在这之内才算「新稿件」并提醒；更早的只是补录。 */
const RECENT = 45 * DAY;

const sameText = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

/**
 * @param {Record<string, object>} all 已有的全部稿件记录
 * @param {string} providerId 这次查询的平台
 * @param {object[]} found 适配器返回的稿件
 * @param {{now?: number, complete?: boolean, first?: boolean}} options
 *   complete：这次查全了（没查全时，不能因为某篇没出现就当它消失）
 *   first：这个平台第一次查成功，只入库不提醒
 * @returns {{next: Record<string, object>, changes: {kind: 'new'|'status'|'gone', ms: object, from?: string}[]}}
 */
export function merge(all, providerId, found, { now = Date.now(), complete = true, first = false } = {}) {
  const next = { ...all };
  const changes = [];
  const seen = new Set();

  for (const f of found || []) {
    if (!f?.id || seen.has(f.id)) continue;
    seen.add(f.id);
    const stage = resolveStage(f);
    const fresh = compact({
      id: f.id,
      provider: providerId,
      journal: clean(f.journal),
      ref: clean(f.ref),
      title: clean(f.title),
      statusText: clean(f.statusText),
      submittedAt: f.submittedAt,
      updatedAt: f.updatedAt,
      url: f.url,
      extra: f.extra,
    });
    fresh.stage = stage;
    fresh.active = f.active ?? !FINAL.has(stage);

    const old = all[f.id];
    if (!old) {
      const notable = !first && fresh.active && (!f.submittedAt || now - f.submittedAt < RECENT);
      const record = {
        ...fresh,
        firstSeen: now,
        lastSeen: now,
        changedAt: Math.min(f.updatedAt || f.submittedAt || now, now),
        history: [{ t: now, status: fresh.statusText || '', stage }],
      };
      if (notable) record.unread = true;
      next[f.id] = record;
      if (notable) changes.push({ kind: 'new', ms: record });
      continue;
    }

    const record = { ...old, ...fresh, lastSeen: now, missed: 0, gone: false };
    delete record.goneAt;
    if (fresh.statusText && !sameText(old.statusText, fresh.statusText)) {
      record.history = [...(old.history || []), { t: now, status: fresh.statusText, stage, from: old.statusText || '' }].slice(-HISTORY_LIMIT);
      record.changedAt = now;
      record.unread = true;
      changes.push({ kind: 'status', ms: record, from: old.statusText || '' });
    }
    next[f.id] = record;
  }

  if (complete) {
    for (const old of Object.values(all)) {
      if (old.provider !== providerId || seen.has(old.id) || old.gone) continue;
      const missed = (old.missed || 0) + 1;
      const record = { ...old, missed };
      if (missed >= GONE_AFTER) {
        Object.assign(record, { gone: true, active: false, goneAt: now });
        changes.push({ kind: 'gone', ms: record });
      }
      next[old.id] = record;
    }
  }
  return { next, changes };
}
