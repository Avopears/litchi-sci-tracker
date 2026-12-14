// Springer Nature 的投稿系统（Nature 系列、Scientific Reports、BMC 和迁过去的 Springer 期刊）。
// 页面解析见 src/parse/springer.js。
//   GET /your-submissions              稿件列表
//   GET /submission-details/<编号>     每篇稿件一页
// 登录状态放在会话 Cookie 里，浏览器重启就没了；但统一登录还记得你时，在标签页里打开列表页会自动续上。
// 所以登录失效时先开一个后台标签页试一次（不填任何账号），一天最多一次；续不上再提醒你登录。
// ⚠ 页面结构来自公开资料，没有用真实账号看过。认不出时报「可能改版了」，不当成没有稿件。

import { changed, signedOut } from '../core/errors.js';
import { compact, DAY, parseDate, sleep } from '../core/util.js';

const ORIGIN = 'https://submission.springernature.com';
const LIST = `${ORIGIN}/your-submissions`;
const MAX_MANUSCRIPTS = 40;
const PAUSE = 400;

async function load(env, url) {
  const reply = await env.http(url);
  const at = new URL(reply.url);
  const page = await env.parse('springerPage', reply.text, reply.url);
  const out = page.login || reply.status === 401 || reply.status === 403;
  if (!out && at.origin !== ORIGIN) throw changed('Springer Nature 把请求转到了别的网站');
  if (!out && !reply.ok) throw changed(`Springer Nature 返回了 HTTP ${reply.status}`);
  return { page, signedOut: out };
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

export default {
  id: 'springer',
  name: 'Springer Nature',
  home: LIST,
  userPages: /^https:\/\/submission\.springernature\.com\//,
  credentialIds: [],
  optIn: true,
  untested: true,

  async fetchAll(env) {
    let front = await load(env, LIST);
    if (front.signedOut) {
      // 标签页续登一天只试一次：续不上时它会白白开着几十秒
      if (Date.now() - (env.data.tabAt || 0) > DAY) {
        env.data.tabAt = Date.now();
        env.log('登录已失效，开后台标签页看能不能自己续上');
        if (await env.renewInTab({ url: LIST, done: (url) => url.startsWith(LIST), timeout: 25000 })) front = await load(env, LIST);
      }
      if (front.signedOut) throw signedOut('Springer Nature 的登录已失效，请在 submission.springernature.com 登录一次');
    }
    env.data.tabAt = 0;

    const links = front.page.details;
    if (!links.length) {
      if (front.page.empty) {
        env.log('0 篇（列表是空的）');
        return { manuscripts: [], complete: true, warnings: [] };
      }
      throw changed('Springer Nature 的稿件列表上没认出稿件，也不是空列表');
    }

    const warnings = [];
    let complete = true;
    if (front.page.hasNext) {
      complete = false;
      warnings.push('稿件列表有分页，只读了第一页');
    }
    if (links.length > MAX_MANUSCRIPTS) {
      complete = false;
      warnings.push(`稿件超过 ${MAX_MANUSCRIPTS} 篇，只读了前面的`);
    }

    const known = new Map(env.known.map((m) => [m.id, m]));
    const readAt = env.data.readAt || {};
    const now = Date.now();
    const stillThere = {};
    const manuscripts = [];
    for (const link of links.slice(0, MAX_MANUSCRIPTS)) {
      const id = `springer:${link.id}`;
      const old = known.get(id);
      // 已经结束的稿件一天看一次就够了
      if (old && !old.active && !old.gone && now - (readAt[link.id] || 0) < DAY) {
        manuscripts.push(carry(old));
        stillThere[link.id] = readAt[link.id];
        continue;
      }
      await sleep(PAUSE);
      try {
        const { page, signedOut: out } = await load(env, link.url);
        if (out) throw signedOut('查到一半登录失效了');
        if (!page.detail?.status) throw changed('稿件页上读不出状态');
        stillThere[link.id] = now;
        manuscripts.push({
          id,
          journal: page.detail.journal || 'Springer Nature',
          title: page.detail.title,
          statusText: page.detail.status,
          updatedAt: parseDate(page.detail.updated) || undefined,
          url: link.url,
          extra: compact({ step: page.detail.step, type: page.detail.type }),
        });
      } catch (e) {
        if (e?.kind === 'signed-out' || e?.kind === 'blocked') throw e;
        // 一篇读不出来不影响其他的；有旧记录就先沿用
        complete = false;
        warnings.push(`${old?.title ? `「${old.title.slice(0, 30)}」` : '有一篇稿件'}没读到：${e?.message || e}`);
        if (old) manuscripts.push(carry(old));
      }
    }
    // 一篇都读不出来：多半是页面和预想的不一样，直接说，不装作查成了
    if (!manuscripts.length) throw changed('Springer Nature 的稿件页上读不出状态，页面可能和预想的不一样');
    env.data.readAt = stillThere;
    env.log(`${manuscripts.length} 篇（列表上 ${links.length} 篇）`);
    return { manuscripts, complete, warnings };
  },
};
