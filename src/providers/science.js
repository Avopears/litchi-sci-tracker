// Science 系列的投稿系统 CTS（cts.sciencemag.org/scc/）：一个单页应用，稿件来自一个接口。
//   GET /scc/api/article/tasks/external      首页「任务」表用的就是它
//     → [ { manuscriptNumber, role, publicationName, articleType, articleTitle, firstAuthorName,
//           articleStatus, lastActivityDate, dueDate, articleUUID, submissionActive, revisionActive, … } ]
//     你是作者、审稿人、顾问的稿件都在里面，用 role 区分；一篇也没有时是 []
//   登录凭证不是自动带上的 Cookie：页面把令牌放在名叫 TOKEN 的 Cookie 里，每次请求再抄进请求头 token。
//   不带这个头：401 {"errorCode": …}
// 这个网站一小时不用就自己退出（TOKEN 这个 Cookie 只留一小时，页面开着才会续），登录还带人机验证。
// 所以这里只在 Cookie 还在的时候查：令牌用完就扔，不保存，也不替网站续期。
// ⚠ 登录、令牌、空列表用真实账号核对过；有稿件时每一行的字段名是从网站自己的页面脚本里读的，没见过真数据。

import { changed, signedOut } from '../core/errors.js';
import { clean, compact, parseDate, plain } from '../core/util.js';

const ORIGIN = 'https://cts.sciencemag.org';
const HOME = `${ORIGIN}/scc/#/home`;
/** Cookie 是页面自己写的，路径可能是 / 也可能是 /scc/：拿应用所在的地址去找，两种都对得上。 */
const APP = `${ORIGIN}/scc/`;
const TASKS = `${ORIGIN}/scc/api/article/tasks/external`;
const SIGN_IN = 'Science 投稿系统一小时不用就会自己退出，现在没有登录。你登录并开着 cts.sciencemag.org 的时候，扩展会顺便查一次。';
/** 令牌是一串 JWT：只有长得像才往请求头里放。 */
const TOKEN_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]+$/;

/** 接口里的一行 → 稿件；不是作者身份的、还没投出去的返回 null。 */
export function taskToManuscript(task) {
  if (!task || !/author/i.test(clean(task.role))) return null;
  const ref = clean(task.manuscriptNumber);
  const key = clean(task.articleUUID) || ref;
  // 第一次投稿还在填表：没有稿件号，或者标着「投稿进行中」
  if (!key || !ref || task.submissionActive === true) return null;
  const waiting = task.revisionActive === true || task.resubmissionActive === true || task.proofRevisionActive === true;
  return {
    id: `science:${key}`,
    journal: plain(task.publicationName) || 'Science',
    ref,
    title: plain(task.articleTitle),
    statusText: plain(task.articleStatus),
    // 网站在等你交修改稿：比状态文字可靠
    stageHint: waiting ? 'revision' : undefined,
    updatedAt: parseDate(task.lastActivityDate) || undefined,
    url: HOME,
    extra: compact({ type: plain(task.articleType), dueAt: parseDate(task.dueDate) || undefined }),
  };
}

export default {
  id: 'science',
  name: 'Science',
  home: HOME,
  userPages: /^https:\/\/cts\.sciencemag\.org\/scc\//,
  credentialIds: [],
  optIn: true,
  untested: true,
  /** 登录留不住：没登录是常态，不为这个发提醒；你打开网站时顺便查。 */
  briefSession: true,

  async fetchAll(env) {
    let token = '';
    try {
      token = decodeURIComponent((await env.cookie(APP, 'TOKEN')) || '');
    } catch {
      // 解不开的值当作没有
    }
    if (!TOKEN_SHAPE.test(token)) throw signedOut(SIGN_IN);

    const reply = await env.http(TASKS, { headers: { Accept: 'application/json;charset=UTF-8', token } });
    if (reply.status === 401 || reply.status === 403) throw signedOut(SIGN_IN);
    const tasks = reply.json();
    if (!reply.ok || !Array.isArray(tasks)) throw changed(`Science 投稿系统的回答和预想的不一样（HTTP ${reply.status}）`);

    const manuscripts = [];
    const seen = new Set();
    for (const task of tasks) {
      const ms = taskToManuscript(task);
      if (!ms || seen.has(ms.id)) continue;
      seen.add(ms.id);
      manuscripts.push(ms);
    }
    const statuses = [...new Set(manuscripts.map((m) => m.statusText).filter(Boolean))].slice(0, 6);
    env.log(`${manuscripts.length} 篇（接口返回 ${tasks.length} 条任务）；状态：${statuses.join('、') || '无'}`);
    return { manuscripts, complete: true, warnings: [] };
  },
};
