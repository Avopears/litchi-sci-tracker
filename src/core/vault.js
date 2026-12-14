// 账号保险箱：只有你在设置页亲手填的账号才会存进来，用来在登录失效后自动重新登录。
// 用 AES-GCM 加密后放在 chrome.storage.local；密钥由浏览器生成、标记为不可导出，放在扩展自己的 IndexedDB 里。
// 账号 id：wiley、mdpi、optica、aip（AIP 各期刊通用）、aip:<期刊网站>（只用于那本期刊）。

import { locked, read } from './store.js';

const DB_NAME = 'litchi-vault';
const KEY_STORE = 'keys';
export const CREDENTIAL_ID = /^(wiley|mdpi|optica|ieee|aip(:[a-z0-9-]{1,63}\.peerx-press\.org)?|scicloud:[A-Za-z0-9_-]{2,24})$/;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(KEY_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function inStore(mode, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(KEY_STORE, mode);
        const request = work(tx.objectStore(KEY_STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request?.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('IndexedDB 事务失败'));
        };
      }),
  );
}

async function masterKey({ create = false } = {}) {
  let key = await inStore('readonly', (store) => store.get('master'));
  if (!key && create) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await inStore('readwrite', (store) => store.put(key, 'master'));
  }
  return key || null;
}

const toBase64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function open() {
  const box = await read('vault', null);
  if (!box) return {};
  const key = await masterKey();
  if (!key) throw new Error('账号保险箱的密钥丢了，请重新填写账号');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(box.iv) }, key, fromBase64(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function seal(content) {
  const key = await masterKey({ create: true });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(content)));
  await chrome.storage.local.set({ vault: { v: 1, iv: toBase64(iv), data: toBase64(data) } });
}

/** @returns {Promise<{id: string, username: string, password: string, savedAt: number}|null>} */
export async function getCredential(id) {
  const all = await locked(open).catch(() => ({}));
  return all[id] ? { id, ...all[id] } : null;
}

export function setCredential(id, username, password) {
  if (!CREDENTIAL_ID.test(id)) return Promise.reject(new Error('不认识的账号类型'));
  return locked(async () => {
    const all = await open().catch(() => ({})); // 密钥丢了就从空的开始
    all[id] = { username, password, savedAt: Date.now() };
    await seal(all);
  });
}

export function deleteCredential(id) {
  return locked(async () => {
    const all = await open().catch(() => ({}));
    delete all[id];
    await seal(all);
  });
}

const mask = (name) => {
  const at = name.indexOf('@');
  const head = name.slice(0, Math.min(3, Math.max(1, at > 0 ? at : name.length - 1)));
  return `${head}***${at > 0 ? name.slice(at) : ''}`;
};

/** 给界面看的摘要：不含密码，用户名打码。 */
export async function credentialSummary() {
  const all = await locked(open).catch(() => ({}));
  return Object.fromEntries(Object.entries(all).map(([id, c]) => [id, { username: mask(c.username), savedAt: c.savedAt }]));
}

/**
 * 全部账号，带密码明文：只给「导出账号」用，在后台里用完就扔。
 * 和上面不一样，保险箱打不开时这里报错，不当成「一个也没有」：导出一个空文件会让人以为备份好了。
 */
export async function listCredentials() {
  const all = await locked(open);
  return Object.entries(all).map(([id, c]) => ({ id, username: c.username, password: c.password, savedAt: c.savedAt || 0 }));
}

/**
 * 把导入的账号并进来。本机没有的加上；本机有的，哪边保存得晚用哪边（一样晚就留本机的）。
 * 不认识的账号类型、缺账号或密码的跳过。返回 { added, updated, kept, skipped, ids }，ids 是这次写进去的。
 */
export function mergeCredentials(incoming) {
  return locked(async () => {
    const all = await open().catch(() => ({}));
    const result = { added: 0, updated: 0, kept: 0, skipped: 0, ids: [] };
    const seen = new Set();
    for (const item of Array.isArray(incoming) ? incoming.slice(0, 500) : []) {
      const id = item?.id;
      const ok = typeof id === 'string' && CREDENTIAL_ID.test(id) && !seen.has(id) && typeof item.username === 'string' && item.username.trim() && typeof item.password === 'string' && item.password;
      if (!ok || item.username.length > 300 || item.password.length > 1000) {
        result.skipped++;
        continue;
      }
      seen.add(id);
      const savedAt = Number.isFinite(item.savedAt) && item.savedAt > 0 ? Math.min(item.savedAt, Date.now()) : 0;
      if (all[id] && (all[id].savedAt || 0) >= savedAt) {
        result.kept++;
        continue;
      }
      result[all[id] ? 'updated' : 'added']++;
      result.ids.push(id);
      all[id] = { username: item.username.trim(), password: item.password, savedAt: savedAt || Date.now() };
    }
    if (result.ids.length) await seal(all);
    return result;
  });
}

export function clearVault() {
  return locked(async () => {
    await chrome.storage.local.remove('vault');
    await inStore('readwrite', (store) => store.clear());
  });
}
