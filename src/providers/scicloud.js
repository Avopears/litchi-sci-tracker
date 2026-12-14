// SciCloud（www.scicloudcenter.com，SciEngine 的投稿系统）：每本期刊在自己的路径下，各自登录。
// 一本期刊算一个平台。页面解析见 src/parse/scicloud.js。
//   GET /<代号>/author/coAuthored   你作为共同作者的稿件；页面左边的菜单里有你名下别的稿件队列和篇数
//   没登录 → 转到 /<代号>/login/index（普通表单，提交到 /<代号>/webAuth，密码不在页面里加工）
// 核对过的只有共同作者这一页。别的队列按菜单上的链接去读、按表头认列，还没见过真实的样子。
// 登录靠会话 Cookie，放久了会失效：没保存账号的话会经常提醒你登录。

import { changed, signedOut } from '../core/errors.js';
import { compact, parseDate, plain, sleep } from '../core/util.js';
import { fillLogin } from '../parse/forms.js';

const ORIGIN = 'https://www.scicloudcenter.com';
const CODE = /^[A-Za-z0-9_-]{2,24}$/;
/** 菜单里不是稿件队列的几项：新投稿（点了会开草稿）、账单、邮件。 */
const NOT_A_QUEUE = /\/author\/(newSubmission|orderList|recentEmail)/i;
const MAX_QUEUES = 6;
const PAUSE = 400;
const WRONG_PASSWORD = /(password|account|user ?name|密码|账号|帐号|用户名)[^<。.]{0,30}(incorrect|invalid|wrong|not (exist|correct)|错误|有误|不正确|不存在)/i;

/** 你贴的网址（如 https://www.scicloudcenter.com/LPE/author/coAuthored）→ 期刊代号；不是 SciCloud 的网址返回 null。 */
export function normalizeScicloudCode(input) {
  let text = String(input || '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let at;
  try {
    at = new URL(text);
  } catch {
    return null;
  }
  if (!/^(www\.)?scicloudcenter\.com$/i.test(at.hostname)) return null;
  const code = at.pathname.split('/')[1] || '';
  return CODE.test(code) ? code : null;
}

/** 一本期刊 → 一个平台。 */
export function scicloudSite(code) {
  const base = `${ORIGIN}/${code}`;
  const list = `${base}/author/coAuthored`;
  const id = `scicloud:${code}`;
  const onLoginPage = (pathname) => pathname.startsWith(`/${code}/login`);

  async function load(env, url, options) {
    const reply = await env.http(url, options);
    const at = new URL(reply.url);
    if (at.origin !== ORIGIN || !at.pathname.startsWith(`/${code}/`)) throw changed(`SciCloud 把 ${code} 的请求转到了别处`);
    const page = await env.parse('scicloudPage', reply.text, reply.url);
    const out = !page.signedIn && (page.hasLogin || onLoginPage(at.pathname));
    if (!page.signedIn && !out) throw changed(`SciCloud ${code} 的页面和预想的不一样`);
    return { reply, page, signedOut: out };
  }

  /** shown：刚读到的登录页。 */
  async function signIn(env, shown) {
    // 上次在后台提交被原样退回过的话，这次不再用同一种方式，直接换标签页填表
    const result = env.data.postRefused ? false : await env.login(async (credential) => {
      const form = await env.parse('loginForm', shown.reply.text, shown.reply.url);
      const target = form && new URL(form.action);
      // 密码只发给这本期刊自己的登录地址
      if (!form || form.method !== 'post' || !form.userField || target.origin !== ORIGIN || !target.pathname.startsWith(`/${code}/`)) return false;
      const after = await load(env, form.action, { form: fillLogin(form, credential), retries: 0 });
      if (!after.signedOut) return true;
      return WRONG_PASSWORD.test(plain(after.reply.text)) ? 'rejected' : 'refused';
    });
    if (result === true) {
      env.log('已用保存的账号在后台重新登录');
      return true;
    }
    if (result === 'refused') {
      env.data.postRefused = true;
      return false;
    }
    if (!env.canFill) return false;
    const ok = await env.renewInTab({
      url: `${base}/login/index`,
      fill: ORIGIN,
      done: (url) => url.startsWith(`${base}/`) && !onLoginPage(new URL(url).pathname),
      probe: async () => !(await load(env, list)).signedOut,
    });
    return !!ok;
  }

  return {
    id,
    name: `SciCloud · ${code}`,
    host: `scicloudcenter.com/${code}`,
    listed: { key: 'scicloudSites', value: code },
    home: list,
    userPages: new RegExp(`^https://www\\.scicloudcenter\\.com/${code}/(?!login)`),
    credentialIds: [id],
    optIn: false,

    async fetchAll(env) {
      let front = await load(env, list);
      if (front.signedOut) {
        env.log('登录已失效，尝试恢复');
        if (await signIn(env, front)) front = await load(env, list);
        if (front.signedOut) throw signedOut(`SciCloud ${code} 的登录已失效，请在这个网站登录一次`);
      }

      const warnings = [];
      const coAuthored = front.page.queues.find((q) => q.url === list);
      if (coAuthored?.count && !front.page.tables) warnings.push('共同作者的稿件页上没认出稿件表');
      // 你自己名下的队列排在前面：同一篇稿件两边都有时，不算成共同作者
      const pages = [];
      const others = front.page.queues.filter((q) => q.url !== list && q.count > 0 && !NOT_A_QUEUE.test(q.url)).slice(0, MAX_QUEUES);
      for (const queue of others) {
        await sleep(PAUSE);
        try {
          const sub = await load(env, queue.url);
          if (sub.signedOut) throw signedOut('查到一半登录失效了');
          if (!sub.page.tables) warnings.push(`「${queue.label}」里标着 ${queue.count} 篇，但没认出稿件表`);
          pages.push({ rows: sub.page.rows, url: queue.url });
        } catch (e) {
          if (e?.kind === 'signed-out' || e?.kind === 'blocked') throw e;
          warnings.push(`「${queue.label}」没读到：${e?.message || e}`);
        }
      }
      pages.push({ rows: front.page.rows, url: list, role: 'co-author' });

      const byRef = new Map();
      for (const page of pages) {
        for (const row of page.rows) {
          if (byRef.has(row.ref) || (row.hasSubmitted && !row.submitted)) continue; // 没有投稿日期的是草稿
          byRef.set(row.ref, {
            id: `${id}:${row.ref}`,
            journal: code,
            ref: row.ref,
            title: row.title,
            statusText: row.status,
            submittedAt: parseDate(row.submitted) || parseDate(row.created) || undefined,
            url: page.url, // 稿件自己的页面要点开才有，没有能直接打开的网址
            extra: compact({ role: page.role, handler: row.handler }),
          });
        }
      }
      const manuscripts = [...byRef.values()];
      env.log(`${manuscripts.length} 篇；菜单上的队列：${front.page.queues.filter((q) => q.count !== null).map((q) => `${q.label} ${q.count}`).join('，') || '没认出'}`);
      return { manuscripts, complete: !warnings.length, warnings };
    },
  };
}
