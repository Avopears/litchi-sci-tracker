// 一次查询结束后，下一次什么时候再查。纯函数。
// 原则：对方或网络的问题很快重试；要你动手的问题不反复打扰；密码被拒就停，免得账号被锁。

import { MINUTE, HOUR } from './util.js';

/**
 * @param {'ok'|'network'|'blocked'|'signed-out'|'rejected'|'changed'|'bug'} outcome
 * @param {{now: number, intervalMs: number, fails?: number, hasCredential?: boolean, random?: () => number}} ctx
 *   fails：连续失败次数（含这一次）
 * @returns {number} 下次查询的时间
 */
export function nextRun(outcome, { now, intervalMs, fails = 1, hasCredential = false, random = Math.random }) {
  const backoff = (base, cap) => now + Math.min(cap, base * 2 ** Math.max(0, fails - 1));
  switch (outcome) {
    case 'ok':
      // 加一点抖动，几个平台不会总在同一分钟一起查
      return now + intervalMs * (0.95 + random() * 0.1);
    case 'network':
      return backoff(10 * MINUTE, intervalMs);
    case 'blocked':
      return backoff(30 * MINUTE, 6 * HOUR);
    case 'signed-out':
      // 有账号：过两小时再自动登录一次。没账号：只能等你登录，半天后再看一眼
      return now + (hasCredential ? Math.max(2 * HOUR, intervalMs) : 12 * HOUR);
    case 'rejected':
      // 不会再拿这个密码去登录（见 authAfter）；半天后只看一眼你是不是自己登录了
      return now + 12 * HOUR;
    default:
      return now + Math.max(intervalMs, HOUR);
  }
}

/** 同一个保存的账号，连续这么多轮登录不上，就不再自动用它登录。 */
export const MAX_LOGIN_FAILS = 2;

/** 这一轮开始时的登录记录：账号换过（重新保存）就从零算起。 */
export function authBefore(saved, credential) {
  const savedAt = credential?.savedAt || 0;
  return saved && saved.savedAt === savedAt ? { savedAt, fails: saved.fails || 0 } : { savedAt, fails: 0 };
}

/** 保存的账号是否已经不能再自动用了。 */
export const burned = (auth) => auth.fails >= MAX_LOGIN_FAILS;

/**
 * 一轮结束后的登录记录。
 * @param {{savedAt: number, fails: number}} auth 这一轮开始时的记录
 * @param {{used: boolean, rejected: boolean}} round used：这一轮把密码发出去过；rejected：网站明确说账号或密码不对
 * @param {string} outcome 这一轮的结果
 */
export function authAfter(auth, round, outcome) {
  if (round.rejected) return { ...auth, fails: MAX_LOGIN_FAILS };
  if (!round.used) return auth;
  if (outcome === 'ok') return { ...auth, fails: 0 };
  // 网络问题、被拦截时登录不上不怪密码
  return outcome === 'signed-out' || outcome === 'rejected' ? { ...auth, fails: auth.fails + 1 } : auth;
}
