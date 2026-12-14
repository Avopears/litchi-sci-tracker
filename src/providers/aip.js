// AIP Publishing 的投稿系统 Peer X-Press：每本期刊一个网站（如 jap.peerx-press.org），各自登录。
// 一个网站算一个平台，各查各的，互不影响。页面解析见 src/parse/aip.js。
//   首页    /cgi-bin/main.plex?form_type=home   没登录时是登录表单；登录后有退出链接和稿件链接
//   稿件页  form_type=view_ms&ms_id=…           「名称 | 值」表格，里面有 Current Stage
// 登录：把首页上的登录表单填好，在后台直接提交，不打开窗口。

import { changed, signedOut } from '../core/errors.js';
import { DAY, parseDate, sleep } from '../core/util.js';
import { fillLogin } from '../parse/forms.js';

const HOST = /^[a-z0-9-]{1,63}\.peerx-press\.org$/;
const MAX_FOLDERS = 6;
const MAX_MANUSCRIPTS = 60;
/** 连续请求之间停一下，别给老系统添压力。 */
const PAUSE = 400;

/** 你填的网址或期刊代号 → 网站主机名；不是 Peer X-Press 的网站返回 null。 */
export function normalizeAipHost(input) {
  let text = String(input || '').trim().toLowerCase();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = `https://${text}`;
  let host;
  try {
    host = new URL(text).hostname;
  } catch {
    return null;
  }
  if (!host.includes('.')) host += '.peerx-press.org';
  return HOST.test(host) ? host : null;
}

const lostSession = () => signedOut('查到一半登录失效了', { midway: true });

/** 一本期刊的网站 → 一个平台。 */
export function aipSite(host) {
  const origin = `https://${host}`;
  const home = `${origin}/cgi-bin/main.plex?form_type=home`;
  const id = `aip:${host}`;
  const code = host.split('.')[0].toUpperCase();

  async function load(env, url, options) {
    const reply = await env.http(url, options);
    if (new URL(reply.url).origin !== origin) throw changed(`${host} 把请求转到了别的网站`);
    return { reply, page: await env.parse('aipPage', reply.text, reply.url) };
  }

  /** shown：刚读到的、没登录的首页。 */
  async function signIn(env, shown) {
    // 上次在后台提交被原样退回过的话，这次不再用同一种方式，直接换标签页填表
    const result = env.data.postRefused ? false : await env.login(async (credential) => {
      if (!shown.page.hasLogin) return false;
      const form = await env.parse('loginForm', shown.reply.text, shown.reply.url);
      // 密码只发给这本期刊自己的网站
      if (!form || form.method !== 'post' || !form.userField || new URL(form.action).origin !== origin) return false;
      const after = await load(env, form.action, { form: fillLogin(form, credential), retries: 0 });
      if (after.page.signedIn) return true;
      return after.page.hasLogin ? 'refused' : false;
    });
    if (result === true) {
      env.log('已用保存的账号在后台重新登录');
      return true;
    }
    // 登录表单原样回来了：这一轮密码已经交过一次，不再交第二次；记下来，下一轮换方式
    if (result === 'refused') {
      env.data.postRefused = true;
      return false;
    }
    // 没有可填的账号：开标签页也没用
    if (!env.canFill) return false;
    // 后台走不通（页面结构变了）时，开一个后台标签页填表
    return env.renewInTab({ url: home, fill: origin, signedInOrigin: origin });
  }

  /** 没重新查的旧记录，原样带上（阶段不重新判断）。 */
  const carry = (old) => ({
    id: old.id,
    journal: old.journal,
    ref: old.ref,
    title: old.title,
    statusText: old.statusText,
    stage: old.stage,
    active: old.active,
    submittedAt: old.submittedAt,
    url: home,
  });

  async function collect(env, front) {
    const warnings = [];
    let complete = true;
    const links = new Map(front.page.manuscripts.map((m) => [m.msId, m]));

    for (const folder of front.page.folders.slice(0, MAX_FOLDERS)) {
      await sleep(PAUSE);
      try {
        const sub = await load(env, folder);
        if (!sub.page.signedIn) throw lostSession();
        for (const m of sub.page.manuscripts) if (!links.has(m.msId)) links.set(m.msId, m);
      } catch (e) {
        if (e?.kind === 'signed-out' || e?.kind === 'blocked') throw e;
        complete = false;
        warnings.push(`有一个稿件文件夹没读到：${e?.message || e}`);
      }
    }
    if (!links.size) env.log(`首页上没有稿件链接。页面上的链接类型：${front.page.kinds.join('、') || '无'}`);
    if (links.size > MAX_MANUSCRIPTS) {
      complete = false;
      warnings.push(`稿件超过 ${MAX_MANUSCRIPTS} 篇，只读了前面的`);
    }

    const known = new Map(env.known.map((m) => [m.id, m]));
    const readAt = env.data.readAt || {};
    const now = Date.now();
    const manuscripts = [];
    const stillThere = {};
    for (const link of [...links.values()].slice(0, MAX_MANUSCRIPTS)) {
      const msId = `${id}:${link.msId}`;
      const old = known.get(msId);
      // 已经结束的稿件一天看一次就够了
      if (old && !old.active && !old.gone && now - (readAt[link.msId] || 0) < DAY) {
        manuscripts.push(carry(old));
        stillThere[link.msId] = readAt[link.msId];
        continue;
      }
      await sleep(PAUSE);
      try {
        const { page } = await load(env, link.url);
        if (!page.detail) {
          if (!page.signedIn) throw lostSession();
          throw changed('稿件页上读不出状态');
        }
        stillThere[link.msId] = now;
        if (page.detail.draft) continue; // 还没投出去的草稿
        const revision = Number(page.detail.revision) || 0;
        manuscripts.push({
          id: msId,
          journal: page.detail.journal || front.page.journal || `AIP ${code}`,
          ref: page.detail.ref || link.msId,
          title: page.detail.title,
          statusText: page.detail.status,
          submittedAt: parseDate(page.detail.submitted) || undefined,
          url: home, // 稿件页的网址带着一次性的会话参数，存下来没用
          extra: revision ? { revision } : undefined,
        });
      } catch (e) {
        if (e?.kind === 'signed-out' || e?.kind === 'blocked') throw e;
        // 一篇读不出来不影响其他的
        complete = false;
        warnings.push(`${old?.ref || link.msId} 没读到：${e?.message || e}`);
      }
    }
    env.data.readAt = stillThere;
    env.log(`${manuscripts.length} 篇`);
    return { manuscripts, complete, warnings };
  }

  return {
    id,
    name: `AIP · ${code}`,
    host,
    listed: { key: 'aipSites', value: host },
    home,
    userPages: new RegExp(`^https://${host.replace(/\./g, '\\.')}/cgi-bin/main\\.plex`),
    credentialIds: [id, 'aip'],
    optIn: false,

    async fetchAll(env) {
      for (let attempt = 1; ; attempt++) {
        let front = await load(env, home);
        if (!front.page.signedIn) {
          env.log('登录已失效，尝试恢复');
          if (await signIn(env, front)) {
            await sleep(1500); // 让服务器把新会话落稳，再读首页
            front = await load(env, home);
            if (!front.page.signedIn) {
              await sleep(3000);
              front = await load(env, home);
            }
          }
          if (!front.page.signedIn) throw signedOut(`${host} 的登录已失效，请在这个网站登录一次`);
        }
        try {
          return await collect(env, front);
        } catch (e) {
          // 查到一半掉线：从头再来一次
          if (!(e?.midway && attempt === 1)) throw e;
          env.log('查到一半登录失效，从头再试一次');
        }
      }
    },
  };
}
