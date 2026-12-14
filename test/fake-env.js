// 假的运行环境：按网址返回预先写好的回答，记下发出过的请求。用来测各平台的查询流程。

import { PARSERS } from '../src/parse/index.js';
import { html } from './harness.js';

/**
 * @param {(request: {url: string, method: string, form: any, headers: object, n: number}) => object|undefined} respond
 *   返回 {status?, url?, text?, json?}；n 是这是第几次请求这个网址
 * @param {object} [options] credential、known、data、tab（renewInTab 的结果或函数）、cookies（{'<网站>|<名字>': 值}）
 */
export function fakeEnv(respond, options = {}) {
  const calls = [];
  const counts = {};
  const logs = [];
  const env = {
    calls,
    logs,
    tabs: [],
    cookiesRead: [],
    logins: 0,
    passwordSent: false,
    get canFill() {
      return !!options.credential && !env.passwordSent;
    },
    data: options.data || {},
    known: options.known || [],
    log: (message) => logs.push(message),
    async cookie(url, name) {
      env.cookiesRead.push(`${url}|${name}`);
      return options.cookies?.[`${url}|${name}`] ?? null;
    },
    async http(url, opts = {}) {
      const method = opts.method || (opts.form ? 'POST' : 'GET');
      counts[url] = (counts[url] || 0) + 1;
      const request = { url, method, form: opts.form, headers: opts.headers || {}, anonymous: !!opts.anonymous, n: counts[url] };
      calls.push(request);
      const r = respond(request);
      if (!r) throw new Error(`测试没有准备这个请求：${method} ${url}`);
      const status = r.status ?? 200;
      const text = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : '');
      return {
        url: r.url || url,
        status,
        ok: status >= 200 && status < 300,
        redirected: !!r.url && r.url !== url,
        text,
        json() {
          try {
            return JSON.parse(text);
          } catch {
            return null;
          }
        },
      };
    },
    parse: async (name, text, url) => PARSERS[name](html(text), url),
    async login(attempt) {
      if (!options.credential || env.logins) return false;
      env.logins++;
      const result = await attempt(options.credential);
      if (result !== false) env.passwordSent = true;
      // 和 core/runner.js 一样：网站明说密码不对就中止这一轮
      if (result === 'rejected') throw Object.assign(new Error('rejected'), { kind: 'rejected' });
      return result;
    },
    async renewInTab(request) {
      env.tabs.push(request);
      return typeof options.tab === 'function' ? options.tab(request) : !!options.tab;
    },
  };
  return env;
}
