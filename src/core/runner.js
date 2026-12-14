// 查一个平台：调用它的 fetchAll，把结果并进本机记录，记下这次的结果和下次什么时候再查。

import { parse } from './dom.js';
import { rejected } from './errors.js';
import { renewInTab } from './login-tab.js';
import { http } from './net.js';
import { authAfter, authBefore, burned, MAX_LOGIN_FAILS, nextRun } from './policy.js';
import { applyResults, getManuscripts, getProviderState, getSettings, log, patchProviderState } from './store.js';
import { MINUTE } from './util.js';
import { getCredential } from './vault.js';

// 一次只查一个平台：不会同时开两个登录标签页，也不会一下子发出一堆请求。
let line = Promise.resolve();
const pending = new Map(); // 平台 id → 正在排队或进行中的那次查询

/** @returns {Promise<{outcome: string, message: string, changes: object[], before: string}>} */
export function check(provider) {
  if (pending.has(provider.id)) return pending.get(provider.id);
  const run = line.then(() => runOnce(provider));
  line = run.catch(() => {});
  const tracked = run.finally(() => pending.delete(provider.id));
  pending.set(provider.id, tracked);
  return tracked;
}

async function firstCredential(ids) {
  for (const id of ids || []) {
    const found = await getCredential(id);
    if (found) return found;
  }
  return null;
}

async function runOnce(provider) {
  const { id, name } = provider;
  const settings = await getSettings();
  const state = await getProviderState(id);
  await patchProviderState(id, { running: Date.now() });

  const credential = await firstCredential(provider.credentialIds);
  const auth = authBefore(state.auth, credential);
  // 同一个账号连续登录不上，就不再拿它去试，免得账号被锁
  const usable = credential && !burned(auth) ? { username: credential.username, password: credential.password } : null;
  const round = { used: false, rejected: false, refused: false, logins: 0 };
  const say = (message, level) => log(name, message, level);

  const env = {
    http,
    parse,
    log: say,
    data: structuredClone(state.data || {}),
    known: Object.values(await getManuscripts()).filter((m) => m.provider === id),
    /** 浏览器里某个网站的一个 Cookie 的值，没有就是 null。只有登录凭证不随请求自动带上的网站才用（Science）。 */
    cookie: async (url, cookieName) => (await chrome.cookies.get({ url, name: cookieName }).catch(() => null))?.value ?? null,
    /** 有保存的账号、这一轮还没用过：登录标签页里可以填。 */
    get canFill() {
      return !!usable && !round.used;
    },

    /** 用保存的账号在后台登录。attempt(账号) → true 成功 | 'rejected' 账号密码不对 | 'refused' 没成功 | false 没法试。一轮只试一次。 */
    async login(attempt) {
      if (!usable || round.logins) return false;
      round.logins++;
      const result = await attempt(usable);
      if (result !== false) round.used = true; // false：没走到提交那一步，密码没发出去
      if (result === 'rejected') {
        round.rejected = true;
        throw rejected(`${name} 说账号或密码不对`);
      }
      if (result === 'refused') round.refused = true;
      return result;
    },

    /** 开一个后台标签页走登录（见 login-tab.js）。成功返回 true。 */
    async renewInTab(options) {
      // 这一轮已经把密码交出去过，标签页里就不再填了
      const fill = env.canFill ? usable : null;
      say(fill ? '打开后台标签页，用保存的账号登录' : '打开后台标签页，看登录能否自己恢复');
      const result = await renewInTab({ ...options, credential: fill });
      if (result.passwordSent) round.used = true;
      say(result.ok ? '标签页登录成功，已关闭' : `标签页登录没成功（${result.reason}），已关闭`, result.ok ? 'info' : 'warn');
      if (result.rejected) {
        round.rejected = true;
        throw rejected(`${name} 说账号或密码不对`);
      }
      return result.ok;
    },
  };

  let outcome = 'ok';
  let message = '';
  let warnings = [];
  let changes = [];
  try {
    const result = await provider.fetchAll(env);
    warnings = result.warnings || [];
    changes = await applyResults(id, result.manuscripts, { complete: result.complete !== false, first: !state.okAt });
    for (const warning of warnings) say(warning, 'warn');
  } catch (e) {
    outcome = e?.kind || 'bug';
    message = e?.message || String(e);
    if (outcome === 'bug') console.error(e);
  }

  const now = Date.now();
  const nextAuth = authAfter(auth, round, outcome);
  if (outcome === 'signed-out' && credential && burned(nextAuth)) {
    outcome = 'rejected';
    message = `用保存的账号登录 ${name}，${MAX_LOGIN_FAILS} 次都没成功。为了不让账号被锁，不会再自动登录。`;
  }
  if (outcome === 'rejected') message += ' 请在设置里核对后重新保存账号，或者自己去网站登录一次。';
  if (outcome !== 'ok') say(message, 'error');

  const fails = outcome === 'ok' ? 0 : (state.fails || 0) + 1;
  const next = {
    running: 0,
    status: outcome,
    message,
    warnings,
    checkedAt: now,
    fails,
    auth: nextAuth,
    data: env.data,
    nextAt: nextRun(outcome, { now, intervalMs: settings.intervalMin * MINUTE, fails, hasCredential: !!usable }),
  };
  if (outcome === 'ok') next.okAt = now;
  await patchProviderState(id, next);
  return { outcome, message, changes, before: state.status || '' };
}
