// 后台走不通时的最后一招：悄悄开一个不抢焦点的标签页走一遍登录，限时，到点一定关掉。
// 页面里的 src/content/login-fill.js 向这里要账号来填表；只有这里登记过的标签页、
// 并且页面确实在指定的登录网站上，才给。密码一次登录只给一回。

import { sleep } from './util.js';

const KEY = 'renewals'; // chrome.storage.session 里记着开过的标签页，后台被回收重启后也能收拾干净
const active = new Map(); // tabId → 进行中的登录

export const isRenewalTab = (tabId) => active.has(tabId);

async function openQuietly(url) {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
  const host = windows.find((w) => !w.incognito);
  if (host) {
    const tab = await chrome.tabs.create({ windowId: host.id, url, active: false });
    return { tabId: tab.id, windowId: null };
  }
  // 一个普通窗口都没有：开一个最小化的
  const created = await chrome.windows.create({ url, state: 'minimized' });
  return { tabId: created.tabs[0].id, windowId: created.id };
}

async function close({ tabId, windowId }) {
  if (windowId != null) await chrome.windows.remove(windowId).catch(() => {});
  else if (tabId != null) await chrome.tabs.remove(tabId).catch(() => {});
}

const record = async (fn) => {
  const list = (await chrome.storage.session.get(KEY))[KEY] || [];
  await chrome.storage.session.set({ [KEY]: fn(list) });
};

/** 关掉上一次没来得及关的登录标签页（后台中途被浏览器回收时会留下）。 */
export async function closeLeftovers() {
  const list = (await chrome.storage.session.get(KEY).catch(() => ({})))[KEY] || [];
  const stale = list.filter((item) => !active.has(item.tabId));
  if (!stale.length) return;
  await Promise.all(stale.map(close));
  await record((now) => now.filter((item) => active.has(item.tabId)));
}

/**
 * @param {object} options
 * @param {string} options.url 打开哪个页面
 * @param {(tabUrl: string) => boolean} [options.done] 标签页到了这样的网址就算登录好了
 * @param {() => Promise<boolean>} [options.probe] 每隔几秒问一次「登录好了吗」
 * @param {string} [options.fill] 允许填账号的登录网站（origin）
 * @param {string} [options.signedInOrigin] 这个网站上的页面脚本可以直接报告「已登录」
 * @param {{username: string, password: string}|null} [options.credential]
 * @param {number} [options.timeout]
 * @returns {Promise<{ok: boolean, passwordSent: boolean, rejected: boolean, reason: string}>}
 */
export async function renewInTab({ url, done, probe, fill, signedInOrigin, credential = null, timeout = 45000 }) {
  const session = { fill: fill || null, signedInOrigin: signedInOrigin || null, credential, usernames: 0, passwordSent: false, flag: '' };
  const deadline = Date.now() + timeout;
  let handle = {};
  let ok = false;
  let reason = 'timeout';
  try {
    handle = await openQuietly(url);
    active.set(handle.tabId, session);
    await record((list) => [...list, { ...handle, until: deadline }]);
    let probedAt = Date.now();
    while (Date.now() < deadline) {
      await sleep(1000);
      let tab;
      try {
        tab = await chrome.tabs.get(handle.tabId);
      } catch {
        reason = 'closed'; // 你把标签页关了
        break;
      }
      if (session.flag === 'signed-in' || (done && tab.url && done(tab.url))) {
        ok = true;
        break;
      }
      if (session.flag) {
        reason = session.flag; // rejected、repeated、stuck
        break;
      }
      if (probe && Date.now() - probedAt >= 6000) {
        probedAt = Date.now();
        if (await probe().catch(() => false)) {
          ok = true;
          break;
        }
      }
    }
  } catch (e) {
    reason = `error: ${e?.message || e}`;
  } finally {
    active.delete(handle.tabId);
    await close(handle);
    await record((list) => list.filter((item) => item.tabId !== handle.tabId)).catch(() => {});
  }
  return { ok, passwordSent: session.passwordSent, rejected: session.flag === 'rejected', reason: ok ? 'ok' : reason };
}

/** 页面脚本发来的消息。返回给它的回答里，只有通过核对的才带账号。 */
export function tabMessage(message, sender) {
  const session = sender.tab && sender.frameId === 0 ? active.get(sender.tab.id) : null;
  if (!session) return { renewal: false };
  let origin = '';
  try {
    origin = new URL(sender.url).origin;
  } catch {
    return { renewal: false };
  }
  const mayFill = !!session.credential && !!session.fill && origin === session.fill;
  switch (message.step) {
    case 'hello':
      return { renewal: true, fill: mayFill, reportSignedIn: origin === session.signedInOrigin };
    case 'username':
      if (!mayFill || session.usernames >= 3) return {};
      session.usernames++;
      return { username: session.credential.username };
    case 'password':
      if (!mayFill) return {};
      if (session.passwordSent) {
        session.flag ||= 'repeated'; // 密码交过了，登录页却又出现：不再交第二次
        return {};
      }
      session.passwordSent = true;
      return { username: session.credential.username, password: session.credential.password };
    case 'rejected':
      if (session.passwordSent && origin === session.fill) session.flag = 'rejected';
      return {};
    case 'stuck': // 页面在等人登录，而我们没有可填的账号
      session.flag ||= 'stuck';
      return {};
    case 'signed-in':
      if (origin === session.signedInOrigin) session.flag = 'signed-in';
      return {};
    default:
      return {};
  }
}
