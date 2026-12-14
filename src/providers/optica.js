// Optica Publishing Group（原 OSA：Optics Express、Optics Letters、Photonics Research 等）
// 的投稿系统 Prism，prism.optica.org。页面解析见 src/parse/optica.js。
//   GET /Author           作者页：通讯作者、共同作者两张稿件表
//   没登录 → 转到 /Account/Login?ReturnUrl=…（邮箱、密码、防伪令牌的普通表单，提交到 /Account/Login）
// 登录失效时把登录表单填好在后台直接提交，不打开窗口；走不通再开后台标签页填表。

import { changed, signedOut } from '../core/errors.js';
import { FINAL, classify } from '../core/stage.js';
import { compact, parseDate, plain } from '../core/util.js';
import { fillLogin } from '../parse/forms.js';

const HOME = 'https://prism.optica.org';
const AUTHOR = `${HOME}/Author`;
const LOGIN = `${HOME}/Account/Login`;
const LOGIN_PAGE = /^\/Account\/Log(in|On)/i;
/** 登录页明确说账号或密码不对。 */
const WRONG_PASSWORD = /(user ?name|e-?mail|password)[^<.]{0,60}(is|are|was)? ?(incorrect|invalid|wrong|not (valid|correct|recogni[sz]ed))|invalid (login|credentials|user ?name|e-?mail|password)|login (attempt )?(failed|was unsuccessful)/i;
const CO_AUTHOR = /co-?\s?author/i;

/** 表格里的一行（见 parse/optica.js）→ 稿件。 */
export function rowToManuscript(row) {
  const stage = classify(row.process);
  return {
    id: `optica:${row.msId}`,
    journal: row.journal || 'Optica',
    ref: row.msId,
    title: row.title,
    // 「Action Required」一栏有字时是要你动手的事，接在状态后面
    statusText: [row.process, row.action].filter(Boolean).join(' · '),
    // 流程已经到头（Rejected、Published）时以它为准，不让后面那一栏的字改变判断
    stage: FINAL.has(stage) ? stage : undefined,
    submittedAt: parseDate(row.started) || undefined,
    url: row.url || AUTHOR,
    extra: compact({ role: CO_AUTHOR.test(row.tab) ? 'co-author' : '', action: row.action }),
  };
}

async function load(env, url, options) {
  const reply = await env.http(url, options);
  const at = new URL(reply.url);
  if (at.origin !== HOME) throw changed('Optica 的投稿系统把请求转到了别的网站');
  const page = await env.parse('opticaPage', reply.text, reply.url);
  return { reply, page, signedOut: page.hasLogin || LOGIN_PAGE.test(at.pathname) };
}

/** shown：刚读到的登录页。 */
async function signIn(env, shown) {
  // 上次在后台提交被原样退回过的话，这次不再用同一种方式，直接换标签页填表
  const result = env.data.postRefused ? false : await env.login(async (credential) => {
    const form = await env.parse('loginForm', shown.reply.text, shown.reply.url);
    // 密码只发给 Prism 自己
    if (!form || form.method !== 'post' || !form.userField || new URL(form.action).origin !== HOME) return false;
    const after = await load(env, form.action, { form: fillLogin(form, credential), retries: 0 });
    if (!after.signedOut) return true;
    return WRONG_PASSWORD.test(plain(after.reply.text)) ? 'rejected' : 'refused';
  });
  if (result === true) {
    env.log('已用保存的账号在后台重新登录');
    return true;
  }
  // 登录页原样回来了：这一轮密码已经交过一次，不再交第二次；记下来，下一轮换方式
  if (result === 'refused') {
    env.data.postRefused = true;
    return false;
  }
  // 没有可填的账号：开标签页也没用
  if (!env.canFill) return false;
  const ok = await env.renewInTab({
    url: `${LOGIN}?ReturnUrl=%2FAuthor`,
    fill: HOME,
    done: (url) => url.startsWith(`${HOME}/`) && !LOGIN_PAGE.test(new URL(url).pathname),
    probe: async () => !(await load(env, AUTHOR)).signedOut,
  });
  return !!ok;
}

export default {
  id: 'optica',
  name: 'Optica (OSA)',
  home: AUTHOR,
  userPages: /^https:\/\/prism\.optica\.org\/(?!Account\/)/i,
  credentialIds: ['optica'],
  optIn: true,

  async fetchAll(env) {
    let front = await load(env, AUTHOR);
    if (front.signedOut) {
      env.log('登录已失效，尝试恢复');
      if (await signIn(env, front)) front = await load(env, AUTHOR);
      if (front.signedOut) throw signedOut('Optica 的登录已失效，请在 prism.optica.org 登录一次');
    }

    const warnings = [];
    const pages = [front.page];
    // 现在两个标签页的表都在作者页里；万一哪天改成点开才加载，这里会去把它读回来
    for (const tab of front.page.tabs.filter((t) => !t.href.startsWith('#')).slice(0, 3)) {
      try {
        const sub = await load(env, tab.href);
        if (sub.signedOut) throw signedOut('查到一半登录失效了');
        for (const row of sub.page.rows) row.tab ||= tab.label;
        pages.push(sub.page);
      } catch (e) {
        if (e?.kind === 'signed-out' || e?.kind === 'blocked') throw e;
        warnings.push(`Optica 的「${tab.label}」标签页没读到：${e?.message || e}`);
      }
    }

    const byId = new Map();
    for (const row of pages.flatMap((p) => p.rows)) if (!byId.has(row.msId)) byId.set(row.msId, row);
    const manuscripts = [...byId.values()].map(rowToManuscript);
    const tables = pages.reduce((n, p) => n + p.tables, 0);
    const ids = pages.reduce((n, p) => n + p.idsInTables, 0);
    if (!tables) warnings.push('Optica 的作者页和预想的不一样，没认出稿件表');
    const coAuthored = manuscripts.filter((m) => m.extra.role).length;
    env.log(`${manuscripts.length} 篇（通讯作者 ${manuscripts.length - coAuthored}，共同作者 ${coAuthored}）；页面上 ${tables} 张稿件表、${ids} 行，标签页：${front.page.tabs.map((t) => `${t.label}→${t.href.startsWith('#') ? t.href : new URL(t.href).pathname}`).join('，') || '无'}`);
    return { manuscripts, complete: !warnings.length, warnings };
  },
};
