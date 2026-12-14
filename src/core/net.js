// 网络请求：带上浏览器里已有的 Cookie（anonymous 时不带），限时，把失败归成几类（见 errors.js）。

import { blocked, network } from './errors.js';
import { sleep } from './util.js';

/** 按响应头或页面里声明的编码解码（老系统常用 ISO-8859-1）。 */
function decode(buffer, contentType) {
  let label = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '')?.[1];
  if (!label) {
    const head = new TextDecoder('latin1').decode(buffer.slice(0, 2048));
    label = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(label || 'utf-8').decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

/** Cloudflare、AWS WAF、Akamai 等的拦截页。接口自己返回的 JSON 错误不算。 */
export function looksLikeChallenge(status, text) {
  const body = String(text || '');
  if (/^\s*[{[]/.test(body)) return false;
  if (status === 202) return body.length < 3000 && /awswaf|challenge/i.test(body);
  if (![403, 429, 503].includes(status)) return false;
  return /just a moment|cf-chl|challenge-platform|cf-browser-verification|awswaf|captcha-delivery|px-captcha|access denied[\s\S]{0,400}reference\s*#/i.test(body);
}

async function once(url, { method, form, headers, timeout, signal, anonymous }) {
  const host = new URL(url).hostname;
  const timer = new AbortController();
  const handle = setTimeout(() => timer.abort(), timeout);
  const init = {
    method,
    headers: { ...headers },
    credentials: anonymous ? 'omit' : 'include',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timer.signal]) : timer.signal,
  };
  if (form) init.body = new URLSearchParams(form);
  let response;
  let buffer;
  try {
    response = await fetch(url, init);
    buffer = await response.arrayBuffer();
  } catch (cause) {
    if (signal?.aborted) throw cause; // 调用方取消的，原样抛出，不重试
    if (timer.signal.aborted) throw network(`${host} 超过 ${Math.round(timeout / 1000)} 秒没有响应`, { cause });
    throw network(`连不上 ${host}`, { cause });
  } finally {
    clearTimeout(handle);
  }
  const text = decode(buffer, response.headers.get('content-type'));
  if (looksLikeChallenge(response.status, text)) throw blocked(`${host} 要求人机验证（HTTP ${response.status}）`);
  if (response.status >= 500 || response.status === 429) throw network(`${host} 暂时不可用（HTTP ${response.status}）`);
  return {
    url: response.url,
    status: response.status,
    ok: response.ok,
    redirected: response.redirected,
    text,
    json() {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
  };
}

/**
 * @param {string} url
 * @param {{method?: string, form?: object|Array, headers?: object, timeout?: number, retries?: number, signal?: AbortSignal, anonymous?: boolean}} options
 *   anonymous：公开接口，不带 Cookie
 * GET 遇到超时、连不上、5xx 时默认再试一次；带表单的请求（登录）绝不自动重试。
 */
export async function http(url, options = {}) {
  const method = options.method || (options.form ? 'POST' : 'GET');
  const attempts = 1 + (options.retries ?? (method === 'GET' ? 1 : 0));
  const settings = { method, form: options.form, headers: options.headers || {}, timeout: options.timeout || 20000, signal: options.signal, anonymous: !!options.anonymous };
  let last;
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(2500);
    try {
      return await once(url, settings);
    } catch (e) {
      if (e?.kind !== 'network') throw e;
      last = e;
    }
  }
  throw last;
}
