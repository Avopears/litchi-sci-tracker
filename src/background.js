// 后台入口（service worker）：定时查询、发通知、响应弹窗和设置页的操作。
// 浏览器随时会回收它，所以这里不靠内存记事：要记的都在 chrome.storage 里，定时靠 chrome.alarms。

import { closeLeftovers, isRenewalTab, tabMessage } from './core/login-tab.js';
import { http } from './core/net.js';
import { check } from './core/runner.js';
import { applyResults, clearEverything, editManuscripts, getAllProviderState, getManuscripts, getProviderState, getSettings, INTERVAL_CHOICES, log, mutate, patchProviderState, setSettings, THEMES } from './core/store.js';
import { MINUTE } from './core/util.js';
import { clearVault, CREDENTIAL_ID, credentialSummary, deleteCredential, setCredential } from './core/vault.js';
import { LANGS, setLang, t, tx } from './core/i18n.js';
import { allProviders, enabledProviders, lookup, needsYou, normalizeAipHost, normalizeScicloudCode, trackId } from './providers/index.js';

const ALARM = 'litchi:tick';
const NEEDS_YOU = new Set(['signed-out', 'rejected']);

// ---------- 定时 ----------

async function reschedule() {
  const [settings, states] = await Promise.all([getSettings(), getAllProviderState()]);
  const enabled = enabledProviders(settings, states);
  if (!enabled.length) return chrome.alarms.clear(ALARM);
  const soonest = Math.min(...enabled.map((p) => states[p.id]?.nextAt || 0));
  // periodInMinutes 是保险：就算某次没排上，半小时后也会再醒来看一眼
  return chrome.alarms.create(ALARM, { when: Math.max(Date.now() + 5000, soonest), periodInMinutes: 30 });
}

/** 查到期的平台。 */
async function tick() {
  await closeLeftovers();
  const [settings, states] = await Promise.all([getSettings(), getAllProviderState()]);
  const due = enabledProviders(settings, states).filter((p) => (states[p.id]?.nextAt || 0) <= Date.now() + 30000);
  await Promise.all(due.map((p) => checkAndTell(p)));
  await reschedule();
}

// ---------- 查询与通知 ----------

const notify = (id, title, message) =>
  chrome.notifications.create(id, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title, message }).catch(() => {});

function describe(change) {
  const ms = change.ms;
  const what = ms.title || ms.ref || t('稿件');
  const where = [ms.journal, ms.ref].filter(Boolean).join(' · ');
  if (change.kind === 'status') return [`${tx(ms.statusText)}`, `${what}\n${where}\n${t('原来是：{from}', { from: tx(change.from) || t('（空）') })}`];
  if (change.kind === 'new') return [t('新稿件：{status}', { status: tx(ms.statusText) || t('已出现') }), `${what}\n${where}`];
  return [t('稿件从网站上消失了'), `${what}\n${where}\n${t('连续几次都没查到，可能被撤回或移除了。')}`];
}

async function checkAndTell(provider, { manual = false } = {}) {
  const result = await check(provider);
  const settings = await getSettings();
  // 通知是后台唯一直接给人看的文字：按设置的语言写。别的提示原样存中文，界面显示时再翻译
  setLang(settings.lang);
  if (settings.notify) {
    for (const change of result.changes.slice(0, 5)) {
      const [title, message] = describe(change);
      notify(`ms|${change.ms.id}|${Date.now()}`, title, message);
    }
    if (result.changes.length > 5) notify(`many|${Date.now()}`, t('Litchi 投稿追踪'), t('还有 {n} 篇稿件有变化，点开扩展看全部。', { n: result.changes.length - 5 }));
    // 需要你动手时只在刚变成这样的时候提醒一次，不反复打扰
    if (!manual && needsYou(provider, result.outcome) && !NEEDS_YOU.has(result.before)) {
      notify(`login|${provider.id}`, t('{name} 需要你登录一次', { name: provider.name }), `${tx(result.message)}\n${t('点这里打开登录页。')}`);
    }
  }
  if (result.outcome === 'ok') chrome.notifications.clear(`login|${provider.id}`).catch(() => {});
  return result;
}

async function refreshBadge() {
  const [settings, states, all] = await Promise.all([getSettings(), getAllProviderState(), getManuscripts()]);
  const unread = Object.values(all).filter((m) => m.unread).length;
  const stuck = enabledProviders(settings, states).some((p) => needsYou(p, states[p.id]?.status));
  await chrome.action.setBadgeBackgroundColor({ color: unread ? '#c2185b' : '#b26a00' });
  await chrome.action.setBadgeText({ text: unread ? String(unread) : stuck ? '!' : '' });
}

// ---------- 弹窗和设置页发来的操作 ----------

const commands = {
  async check({ id }) {
    const [settings, states] = await Promise.all([getSettings(), getAllProviderState()]);
    const targets = enabledProviders(settings, states).filter((p) => !id || p.id === id);
    const results = await Promise.all(targets.map((p) => checkAndTell(p, { manual: true })));
    await reschedule();
    return results.map((r, i) => ({ id: targets[i].id, outcome: r.outcome, message: r.message }));
  },

  async setEnabled({ id, enabled }) {
    const provider = allProviders(await getSettings()).find((p) => p.id === id);
    if (!provider) throw new Error('没有这个平台');
    await patchProviderState(id, { enabled: !!enabled, nextAt: 0 });
    if (enabled) checkAndTell(provider, { manual: true }).then(reschedule);
    else await reschedule();
  },

  /** 添加一本期刊的投稿网站：SciCloud 的（网址里带 scicloudcenter.com），或者 AIP 的。 */
  async addSite({ input }) {
    const code = normalizeScicloudCode(input);
    const [key, value] = code ? ['scicloudSites', code] : ['aipSites', normalizeAipHost(input)];
    if (!value) throw new Error('没认出这个网址。AIP 的长这样：jap.peerx-press.org；SciCloud 的长这样：www.scicloudcenter.com/LPE');
    const settings = await getSettings();
    if (!settings[key].includes(value)) await setSettings({ [key]: [...settings[key], value] });
    const provider = allProviders(await getSettings()).find((p) => p.listed?.key === key && p.listed.value === value);
    await patchProviderState(provider.id, { enabled: true, nextAt: 0 });
    checkAndTell(provider, { manual: true }).then(reschedule);
    return { host: provider.host, id: provider.id };
  },

  async removeSite({ host }) {
    const settings = await getSettings();
    const provider = allProviders(settings).find((p) => p.listed && p.host === host);
    if (!provider) throw new Error('没有这个期刊网站');
    const { key, value } = provider.listed;
    await setSettings({ [key]: settings[key].filter((v) => v !== value) });
    const id = provider.id;
    await mutate('prov', {}, (all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
    await editManuscripts((all) => {
      for (const key of Object.keys(all)) if (all[key].provider === id) delete all[key];
      return all;
    });
    await deleteCredential(id).catch(() => {});
    await reschedule();
  },

  /** 加一条 Elsevier 追踪链接。先查一次，查得到才加；查到的稿件直接入库，不弹「新稿件」通知。 */
  async addTrack({ input }) {
    const uuid = trackId(input);
    if (!uuid) throw new Error('没认出追踪链接。它在 Elsevier 的投稿确认邮件里，长这样：track.authorhub.elsevier.com/?uuid=…');
    const settings = await getSettings();
    if (settings.elsevierTracks.includes(uuid)) throw new Error('这条链接已经添加过了');
    const found = await lookup(http, uuid);
    if (!found) throw new Error('Elsevier 查不到这条链接对应的稿件。检查是否贴全；审稿已经结束的稿件也查不到。');
    await setSettings({ elsevierTracks: [...settings.elsevierTracks, uuid] });
    await patchProviderState('elsevier', (state) => ({ ...state, data: { ...state.data, refs: { ...state.data?.refs, [uuid]: found.id } } }));
    await applyResults('elsevier', [found], { complete: false, first: true });
    await reschedule();
    return { ref: found.ref, journal: found.journal };
  },

  async removeTrack({ uuid }) {
    const settings = await getSettings();
    await setSettings({ elsevierTracks: settings.elsevierTracks.filter((u) => u !== uuid) });
    const refs = { ...(await getProviderState('elsevier')).data?.refs };
    const msId = refs[uuid];
    delete refs[uuid];
    await patchProviderState('elsevier', (state) => ({ ...state, data: { ...state.data, refs } }));
    // 另一条链接也指向这篇稿件时，记录留着
    if (msId && !Object.values(refs).includes(msId)) await commands.forget({ id: msId });
  },

  async saveCredential({ id, username, password }) {
    if (!CREDENTIAL_ID.test(id || '')) throw new Error('不认识的账号类型');
    if (!username?.trim() || !password) throw new Error('账号和密码都要填');
    await setCredential(id, username.trim(), password);
    // 换了账号：马上再查一次用得上它的平台
    const [settings, states] = await Promise.all([getSettings(), getAllProviderState()]);
    for (const provider of enabledProviders(settings, states)) {
      if (provider.credentialIds.includes(id) && states[provider.id]?.status !== 'ok') checkAndTell(provider, { manual: true }).then(reschedule);
    }
  },

  deleteCredential: ({ id }) => deleteCredential(id),
  credentials: () => credentialSummary(),

  async settings({ patch }) {
    const next = {};
    if (INTERVAL_CHOICES.includes(patch?.intervalMin)) next.intervalMin = patch.intervalMin;
    if (typeof patch?.notify === 'boolean') next.notify = patch.notify;
    if (LANGS.includes(patch?.lang)) next.lang = patch.lang;
    if (THEMES.includes(patch?.theme)) next.theme = patch.theme;
    await setSettings(next);
    if (next.intervalMin) {
      // 间隔改了：按新间隔重排还没到点的查询
      const states = await getAllProviderState();
      for (const [id, state] of Object.entries(states)) {
        if (state.status === 'ok' && state.checkedAt) await patchProviderState(id, { nextAt: state.checkedAt + next.intervalMin * MINUTE });
      }
      await reschedule();
    }
  },

  markRead: ({ ids }) =>
    editManuscripts((all) => {
      for (const key of ids || Object.keys(all)) if (all[key]?.unread) all[key] = { ...all[key], unread: false };
      return all;
    }),

  forget: ({ id }) =>
    editManuscripts((all) => {
      delete all[id];
      return all;
    }),

  /** 从备份文件恢复：设置、启用了哪些平台、稿件记录。账号不在备份里。 */
  async restore({ backup }) {
    if (backup?.app !== 'litchi' || typeof backup.manuscripts !== 'object') throw new Error('这不是 Litchi 的备份文件');
    const sites = (backup.settings?.aipSites || []).map(normalizeAipHost).filter(Boolean);
    const settings = await getSettings();
    const codes = (Array.isArray(backup.settings?.scicloudSites) ? backup.settings.scicloudSites : []).map((code) => normalizeScicloudCode(`www.scicloudcenter.com/${code}`)).filter(Boolean);
    const tracks = (Array.isArray(backup.settings?.elsevierTracks) ? backup.settings.elsevierTracks : []).map(trackId).filter(Boolean);
    await setSettings({ aipSites: [...new Set([...settings.aipSites, ...sites])], elsevierTracks: [...new Set([...settings.elsevierTracks, ...tracks])], scicloudSites: [...new Set([...settings.scicloudSites, ...codes])] });
    await commands.settings({ patch: backup.settings || {} });
    const known = new Set(allProviders(await getSettings()).map((p) => p.id));
    for (const [id, enabled] of Object.entries(backup.enabled || {})) {
      if (known.has(id)) await patchProviderState(id, { enabled: !!enabled });
    }
    let count = 0;
    await editManuscripts((all) => {
      for (const [key, ms] of Object.entries(backup.manuscripts)) {
        if (ms?.id !== key || !known.has(ms.provider) || all[key]) continue; // 本机已有的记录不覆盖
        all[key] = ms;
        count++;
      }
      return all;
    });
    await reschedule();
    return { count };
  },

  async wipe() {
    await clearVault().catch(() => {});
    await clearEverything();
    await chrome.alarms.clear(ALARM);
  },
};

const fromOurPages = (sender) => sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || message.to === 'litchi-offscreen') return false;
  if (message.type === 'litchi:renewal') {
    reply(tabMessage(message, sender));
    return false;
  }
  const command = fromOurPages(sender) && Object.hasOwn(commands, message.cmd) ? commands[message.cmd] : null;
  if (!command) return false;
  Promise.resolve()
    .then(() => command(message))
    .then(
      (data) => reply({ ok: true, data }),
      (e) => reply({ ok: false, error: e?.message || String(e) }),
    );
  return true; // 稍后再回答
});

// ---------- 浏览器事件 ----------

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) tick();
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    await log('Litchi', '已安装');
    chrome.runtime.openOptionsPage();
  }
  await closeLeftovers();
  await reschedule();
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await closeLeftovers();
  await reschedule();
  await refreshBadge();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.ms || changes.prov)) refreshBadge();
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const [kind, id] = notificationId.split('|');
  chrome.notifications.clear(notificationId);
  if (kind === 'login') {
    const provider = allProviders(await getSettings()).find((p) => p.id === id);
    if (provider) chrome.tabs.create({ url: provider.home });
  } else if (kind === 'ms') {
    const ms = (await getManuscripts())[id];
    if (ms?.url) chrome.tabs.create({ url: ms.url });
    commands.markRead({ ids: [id] });
  }
});

// 你自己在网站上登录之后，不用等到下一次定时：马上再查。
const recheck = new Map(); // 平台 id → 定时器
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  // 单页应用（Science）登录后只换网址里 # 后面的部分，不会再有一次「加载完成」
  if (!(change.status === 'complete' || change.url) || !tab.url || isRenewalTab(tabId)) return;
  if (!/^https:\/\/(authors\.wiley\.com|susy\.mdpi\.com|prism\.optica\.org|ieee\.submission\.researchexchange\.com|submission\.springernature\.com|cts\.sciencemag\.org|www\.scicloudcenter\.com|[a-z0-9-]+\.peerx-press\.org)\//.test(tab.url)) return;
  const [settings, states] = await Promise.all([getSettings(), getAllProviderState()]);
  for (const provider of enabledProviders(settings, states)) {
    const state = states[provider.id];
    // 登录留不住的网站：趁你开着它的时候查，十分钟内查到过就不重复
    const wanted = provider.briefSession ? !(state?.status === 'ok' && Date.now() - (state.okAt || 0) < 10 * 60000) : change.status === 'complete' && NEEDS_YOU.has(state?.status);
    if (!wanted || !provider.userPages.test(tab.url) || recheck.has(provider.id)) continue;
    recheck.set(
      provider.id,
      setTimeout(() => {
        recheck.delete(provider.id);
        checkAndTell(provider, { manual: true }).then(reschedule);
      }, 4000),
    );
  }
});
