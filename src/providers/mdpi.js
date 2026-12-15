// MDPI 投稿系统 susy.mdpi.com（登录在 auth.mdpi.com）。稿件分散在三处，合起来才全：
//   1. 接口：你自己投的稿件，分进行中、已发表、已拒稿三个列表
//      GET /user/ajax/get_api_jwt        → {"token": "…"}；没登录返回 401
//          令牌四小时过期，而这个接口给的是会话里存着的那个，过期了也照给。
//      GET /user/ajax/refresh_api_jwt    → {"token": "…"}，换一个新的。网站自己就是在稿件接口答 401 时调它再重试
//      GET /restapi/my_manuscript/list?status_type=…&current_page=1&page_size=50
//          请求头 susy-auth-token: Bearer <token>、susy-csrf-token；令牌过期返回 401，没登录返回 403
//          → {"success": true, "data": {"results": [稿件…], "count": 总数}}
//   2. Author Dashboard（/user/myprofile）：所有进行中的稿件，包括你是共同作者的。
//      页面里还有 susy_csrf_token: '…'；没登录会被转到登录页
//   3. Co-Authored Manuscripts（/user/manuscripts/co-authored）：共同作者稿件，带期刊名
// 后两个是服务器渲染的表格，解析见 src/parse/mdpi.js。
// 页面能打开不等于登录还有效：以令牌接口为准，拿不到令牌就按登录失效处理并自动重新登录。
// 反过来，稿件接口答 401 也不等于登录失效：多半只是令牌过期，先换令牌；换了还不行才去恢复登录。

import { changed, signedOut } from '../core/errors.js';
import { compact, parseDate, plain } from '../core/util.js';
import { fillLogin } from '../parse/forms.js';

const HOME = 'https://susy.mdpi.com';
const AUTH = 'https://auth.mdpi.com';
const DASHBOARD = `${HOME}/user/myprofile`;
const CO_AUTHORED = `${HOME}/user/manuscripts/co-authored`;
const TOKEN = `${HOME}/user/ajax/get_api_jwt`;
const REFRESH = `${HOME}/user/ajax/refresh_api_jwt`;
const API = `${HOME}/restapi/my_manuscript/list`;
const LOGIN = `${HOME}/user/login`;
const AJAX = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' };
/** 网站把你自己投的稿件分成三个列表。 */
const LISTS = ['under_processing', 'published', 'rejected'];
const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const DENIED = [401, 403];
/** 登录页明确说账号或密码不对。 */
const WRONG_PASSWORD = /invalid credentials|bad credentials|(incorrect|wrong|invalid) (user ?name|e-?mail|password|login)|(e-?mail|password)[^<.]{0,40} (is|are) (incorrect|invalid|wrong)/i;

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

/** 只收投稿系统自己的链接。 */
function ownLink(link) {
  if (!link) return '';
  try {
    const target = new URL(link, HOME);
    return target.origin === HOME ? target.href : '';
  } catch {
    return '';
  }
}

/** 接口里的一行 → 稿件。list 是它所在的列表。 */
export function rowToManuscript(row, list) {
  if (!row?.ms_id) return null;
  const journal = typeof row.journal === 'object' ? row.journal?.name || row.journal?.title : row.journal;
  return {
    id: `mdpi:${row.ms_id}`,
    journal: plain(journal),
    ref: String(row.ms_id),
    title: plain(row.title),
    statusText: plain(row.status),
    // 所在的列表比状态文字可靠：已发表、已拒稿两个列表里的都不算进行中
    stageHint: list === 'published' ? 'published' : list === 'rejected' ? 'rejected' : undefined,
    active: list === 'under_processing' ? undefined : false,
    submittedAt: parseDate(row.submission_date) || undefined,
    url: ownLink(row.view_url),
    extra: compact({ section: plain(row.section), specialIssue: plain(row.special_issue), doi: plain(row.doi) }),
  };
}

/** 页面表格里的一行（见 parse/mdpi.js）→ 稿件。 */
export function tableRowToManuscript(row) {
  return {
    id: `mdpi:${row.msId}`,
    journal: row.journal,
    ref: row.msId,
    title: row.title,
    statusText: row.status,
    submittedAt: parseDate(row.submitted) || undefined,
    url: ownLink(row.url),
    extra: row.section ? { section: row.section } : undefined,
  };
}

/** 稿件号的前缀就是期刊的代号（electronics-1234567）：别处都没给期刊名时拿它顶上。 */
const journalFromId = (ref) => {
  const code = String(ref).split('-')[0];
  return code ? code[0].toUpperCase() + code.slice(1) : 'MDPI';
};

/** 共同作者页把长标题截到 60 个字符，后面接 " ..."；Dashboard 和接口给的是完整的。 */
const CUT = /\s*(\.{3}|…)\s*$/;
/** 两个标题留哪个：新的是被截短的、旧的是完整的，而且开头对得上，就留旧的。 */
export function fullerTitle(current, next) {
  if (!next || !current || !CUT.test(next) || CUT.test(current)) return next || current;
  const stem = next.replace(CUT, '').toLowerCase();
  return current.toLowerCase().startsWith(stem) ? current : next;
}

/**
 * 把几处读到的稿件合成一份。同一篇出现在多处时，后面的来源补充、覆盖前面的（空字段不覆盖；截短的标题不盖掉完整的）。
 * @param {object[][]} sources 按可信程度从低到高排
 */
export function combine(...sources) {
  const byId = new Map();
  for (const ms of sources.flat()) {
    const before = byId.get(ms.id);
    const merged = { ...before, ...compact(ms) };
    const title = fullerTitle(before?.title, ms.title);
    if (title) merged.title = title;
    byId.set(ms.id, merged);
  }
  return [...byId.values()].map((ms) => ({ ...ms, journal: ms.journal || journalFromId(ms.ref), url: ms.url || DASHBOARD }));
}

/** 有效的会话 → {csrf, token, dashboard}；没登录 → null。dashboard 是顺手读到的 Dashboard 页面。 */
async function openSession(env) {
  const page = await env.http(DASHBOARD);
  if (originOf(page.url) !== HOME || DENIED.includes(page.status)) return null;
  const csrf = /susy_csrf_token['"]?\s*[:=]\s*['"]([^'"]+)['"]/.exec(page.text)?.[1];
  const reply = await env.http(TOKEN, { headers: AJAX });
  const token = reply.ok ? reply.json()?.token : null;
  if (!token) {
    if (DENIED.includes(reply.status) || !csrf) return null;
    throw changed(`MDPI 的令牌接口返回了没见过的内容（HTTP ${reply.status}）`);
  }
  if (!csrf) throw changed('MDPI 的 Dashboard 页里找不到 CSRF 令牌');
  return { csrf, token, dashboard: page };
}

/** 给会话换一个新的接口令牌（旧的四小时过期）。换到了返回 true；一个会话只换一次。 */
async function refreshToken(env, session) {
  if (session.refreshed) return false;
  session.refreshed = true;
  const reply = await env.http(REFRESH, { headers: AJAX });
  const token = reply.ok ? reply.json()?.token : null;
  if (!token || token === session.token) return false;
  session.token = token;
  return true;
}

/** 读三个列表；令牌过期就换一个再读；换了还被拒（会话失效）返回 null。 */
async function readLists(env, session) {
  const ask = (url) => env.http(url, { headers: { ...AJAX, 'susy-auth-token': `Bearer ${session.token}`, 'susy-csrf-token': session.csrf } });
  const manuscripts = [];
  const warnings = [];
  for (const list of LISTS) {
    let got = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = `${API}?status_type=${list}&current_page=${page}&page_size=${PAGE_SIZE}`;
      let reply = await ask(url);
      if (DENIED.includes(reply.status) && (await refreshToken(env, session))) {
        env.log('接口令牌过期了，已换新的');
        reply = await ask(url);
      }
      if (DENIED.includes(reply.status)) return null;
      const body = reply.json();
      const rows = body?.data?.results;
      if (!reply.ok || body?.success === false || !Array.isArray(rows)) throw changed(`MDPI 的稿件接口返回了没见过的内容（HTTP ${reply.status}）`);
      for (const row of rows) {
        const ms = rowToManuscript(row, list);
        if (ms) manuscripts.push(ms);
      }
      got += rows.length;
      const total = Number(body.data.count) || 0;
      if (!rows.length || got >= total) break;
      if (page === MAX_PAGES) warnings.push(`MDPI「${list}」列表超过 ${MAX_PAGES * PAGE_SIZE} 篇，只读了前面的`);
    }
  }
  return { manuscripts, warnings };
}

/** 从一个页面的表格里读稿件。读不好不算失败，只记一条提醒。 */
async function readTable(env, label, load) {
  try {
    const page = await load();
    if (originOf(page.url) !== HOME || !page.ok) return { manuscripts: [], warnings: [`MDPI 的${label}没读到（HTTP ${page.status}）`] };
    const parsed = await env.parse('mdpiTables', page.text, page.url);
    const warnings = [];
    if (!parsed.recognised) warnings.push(`MDPI 的${label}和预想的不一样，没认出稿件表`);
    else if (parsed.idsOnPage > parsed.rows.length) warnings.push(`MDPI 的${label}上有 ${parsed.idsOnPage} 个稿件号，只认出 ${parsed.rows.length} 篇`);
    if (parsed.more) warnings.push(`MDPI 的${label}可能还有下一页，目前只读第一页`);
    return { manuscripts: parsed.rows.map(tableRowToManuscript), warnings };
  } catch (e) {
    if (e?.kind === 'blocked') throw e;
    return { manuscripts: [], warnings: [`MDPI 的${label}没读到：${e?.message || e}`] };
  }
}

/** 登录失效后恢复会话：成功返回新会话，否则 null。 */
async function renew(env) {
  // 统一登录可能还记得你：走一遍跳转就回到投稿系统了
  const page = await env.http(LOGIN, { retries: 0 });
  if (originOf(page.url) === HOME) {
    const session = await openSession(env);
    if (session) {
      env.log('统一登录还有效，已恢复，没有用到密码');
      return session;
    }
  }
  // 用保存的账号在后台提交登录表单，不打开窗口。
  // 上次这样提交被原样退回过的话，这次不再用同一种方式，直接换标签页填表。
  const result = env.data.postRefused ? false : await env.login(async (credential) => {
    if (originOf(page.url) !== AUTH) return false;
    const form = await env.parse('loginForm', page.text, page.url);
    // 密码只发给 MDPI 自己的登录地址
    if (!form || form.method !== 'post' || !form.userField || originOf(form.action) !== AUTH) return false;
    const after = await env.http(form.action, { form: fillLogin(form, credential), retries: 0 });
    if (originOf(after.url) === HOME) return true;
    if (originOf(after.url) !== AUTH) return false;
    return WRONG_PASSWORD.test(plain(after.text)) ? 'rejected' : 'refused';
  });
  if (result === true) {
    const session = await openSession(env);
    if (session) {
      env.log('已用保存的账号在后台重新登录');
      return session;
    }
  }
  // 登录页原样回来了：这一轮密码已经交过一次，不再交第二次；记下来，下一轮换方式
  if (result === 'refused') {
    env.data.postRefused = true;
    return null;
  }
  // 没有可填的账号：开标签页也没用（统一登录还记得你的情况，上面第一步已经试过）
  if (!env.canFill) return null;
  // 后台走不通（页面结构变了）时，开一个后台标签页填表
  const ok = await env.renewInTab({
    url: LOGIN,
    fill: AUTH,
    done: (url) => originOf(url) === HOME && !/\/user\/login/.test(url),
    probe: async () => !!(await openSession(env)),
  });
  return ok ? openSession(env) : null;
}

export default {
  id: 'mdpi',
  name: 'MDPI',
  home: DASHBOARD,
  userPages: /^https:\/\/susy\.mdpi\.com\/(?!user\/login)/,
  credentialIds: ['mdpi'],
  optIn: true,

  async fetchAll(env) {
    let session = await openSession(env);
    let renewed = false;
    if (!session) {
      env.log('登录已失效，尝试恢复');
      renewed = true;
      session = await renew(env);
    }
    let lists = session && (await readLists(env, session));
    if (session && !lists && !renewed) {
      env.log('令牌被拒，尝试恢复登录');
      session = await renew(env);
      lists = session && (await readLists(env, session));
    }
    if (!session) throw signedOut('MDPI 的登录已失效，请在 susy.mdpi.com 登录一次');
    // 登录是好的（页面打得开、令牌也拿得到），稿件接口却不认：这不是你登录一次能解决的
    if (!lists) throw changed('MDPI 的稿件接口不认刚拿到的令牌');

    const dashboard = await readTable(env, ' Dashboard ', async () => session.dashboard);
    const coAuthored = await readTable(env, '共同作者页', () => env.http(CO_AUTHORED));
    // 接口的数据最全，其次是共同作者页（有期刊名），Dashboard 垫底
    const manuscripts = combine(dashboard.manuscripts, coAuthored.manuscripts, lists.manuscripts);
    // 已经结束的共同作者稿件只在共同作者页上有，标题是截短的：以前见过完整的就接着用
    const known = new Map(env.known.map((m) => [m.id, m.title]));
    for (const ms of manuscripts) ms.title = fullerTitle(known.get(ms.id), ms.title) || ms.title;
    const warnings = [...lists.warnings, ...dashboard.warnings, ...coAuthored.warnings];
    env.log(`${manuscripts.length} 篇（接口 ${lists.manuscripts.length}，Dashboard ${dashboard.manuscripts.length}，共同作者页 ${coAuthored.manuscripts.length}）`);
    return { manuscripts, complete: !warnings.length, warnings };
  },
};
