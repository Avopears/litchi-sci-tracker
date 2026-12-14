// 平台清单。每个平台是一个对象：
//   id, name, home（平台的主页）, signIn（让你去登录时打开的页面，没有就用 home）, userPages（你自己打开这些页面说明刚登录过）,
//   credentialIds（依次找这几个保存的账号）, optIn（要在设置里打开才查）,
//   noLogin（不用登录就能查，界面上不显示账号一栏）, idle（现在没有东西可查，不排定时）,
//   untested（还没有用真实账号验证过，界面上会说明）,
//   host、listed（你自己添加的期刊网站：显示用的地址，和它记在设置的哪个清单里）,
//   fetchAll(env) → {manuscripts, complete, warnings}，登录恢复不了时抛 signedOut。
// env 由 core/runner.js 提供：http、parse、log、login、renewInTab、known、data。

import wiley from './wiley.js';
import mdpi from './mdpi.js';
import optica from './optica.js';
import { elsevier, lookup, trackId } from './elsevier.js';
import ieee from './ieee.js';
import science from './science.js';
import springer from './springer.js';
import { aipSite, normalizeAipHost } from './aip.js';
import { normalizeScicloudCode, scicloudSite } from './scicloud.js';

/** 这个平台现在要你动手（去登录、改密码）吗？登录本来就留不住的网站，没登录不算。 */
export const needsYou = (provider, status) => status === 'rejected' || (status === 'signed-out' && !provider.briefSession);

export { lookup, normalizeAipHost, normalizeScicloudCode, trackId };

/** 所有平台：几家大的，加上你添加的每个期刊网站（AIP、SciCloud 都是一本期刊一个网站）。 */
export function allProviders(settings) {
  const hosts = [...new Set((settings?.aipSites || []).map(normalizeAipHost).filter(Boolean))];
  const codes = [...new Set((settings?.scicloudSites || []).map((code) => normalizeScicloudCode(`www.scicloudcenter.com/${code}`)).filter(Boolean))];
  return [wiley, mdpi, optica, elsevier(settings?.elsevierTracks), ieee, springer, science, ...hosts.map(aipSite), ...codes.map(scicloudSite)];
}

/** 开关是不是开着。 */
export const isEnabled = (provider, state) => (provider.optIn ? state?.enabled === true : state?.enabled !== false);
/** 会不会去查：开关开着，而且有东西可查。 */
export const isChecked = (provider, state) => isEnabled(provider, state) && !provider.idle;

export function enabledProviders(settings, states) {
  return allProviders(settings).filter((p) => isChecked(p, states?.[p.id]));
}
