// 把整个后台（src/background.js）在假的 chrome 和假的网络上跑起来，从「设置页发命令」一路测到「存储和通知」。

import { installFakeChrome, installFakeFetch } from './fake-chrome.js';
import { equal, ok, suite, test } from './harness.js';

const fake = installFakeChrome();
const S = 'https://susy.mdpi.com';
const LOGIN_PAGE = `<form action="/login_check" method="post"><input type="email" name="_username"><input type="password" name="_password"><input type="hidden" name="_csrf_token" value="c"><input type="submit" value="Continue"></form>`;

// 一个假的 MDPI：能掉线，能改稿件状态，能决定密码对不对
const site = { signedIn: true, status: 'Pending review', acceptPassword: true, down: false, posts: 0 };
// 一个假的 Elsevier 追踪接口：只认 T1
const T_API = 'https://tnlkuelk67.execute-api.us-east-1.amazonaws.com/tracker/';
const T1 = '0a1b2c3d-1111-4aaa-8bbb-000000000001';
const T2 = '0a1b2c3d-2222-4aaa-8bbb-000000000002';
const tracker = { completed: '0' };
const net = installFakeFetch(({ url, method }) => {
  if (url.startsWith(T_API)) {
    if (url !== T_API + T1) return { status: 404, text: '' };
    return { json: { PubdNumber: 'DEMO-D-26-00001', ManuscriptTitle: 'Tracked paper', JournalName: 'Journal of Demonstrations', JournalAcronym: 'DEMO', Status: 3, SubmissionDate: Math.round(Date.now() / 1000) - 86400, LastUpdated: Math.round(Date.now() / 1000) - 3600, LatestRevisionNumber: 0, ReviewSummary: { ReviewInvitationsSent: '2+', ReviewInvitationsAccepted: '2', ReviewsCompleted: tracker.completed } } };
  }
  if (site.down) return null;
  if (url === `${S}/user/myprofile`) return site.signedIn ? { text: "susy_csrf_token: 'csrf-9'" } : { url: 'https://auth.mdpi.com/login', text: LOGIN_PAGE };
  if (url === `${S}/user/manuscripts/co-authored`) return site.signedIn ? { text: '<h1>Co-Authored Manuscripts</h1>' } : { url: 'https://auth.mdpi.com/login', text: LOGIN_PAGE };
  if (url === `${S}/user/ajax/get_api_jwt`) return site.signedIn ? { json: { token: 't' } } : { status: 401, text: '/user/login' };
  if (url === `${S}/user/login`) return { url: 'https://auth.mdpi.com/login', text: LOGIN_PAGE };
  if (url.startsWith(`${S}/restapi/my_manuscript/list`)) {
    if (!site.signedIn) return { status: 403, json: { success: false } };
    const live = url.includes('status_type=under_processing');
    const results = live ? [{ ms_id: 'examples-1', title: 'Paper', journal: 'Examples', submission_date: '2026-12-01', status: site.status }] : [];
    return { json: { success: true, data: { results, count: results.length } } };
  }
  if (method === 'POST' && url === 'https://auth.mdpi.com/login_check') {
    site.posts++;
    if (!site.acceptPassword) return { url: 'https://auth.mdpi.com/login', text: LOGIN_PAGE };
    site.signedIn = true;
    return { url: `${S}/user/manage_accounts`, text: 'ok' };
  }
  return null;
});

// 假 chrome 装好之后才能加载用到 chrome.* 的模块
await import('../src/offscreen.js');
await import('../src/background.js');
const store = await import('../src/core/store.js');
const vault = await import('../src/core/vault.js');
const { tabMessage, renewInTab, closeLeftovers } = await import('../src/core/login-tab.js');

const send = (cmd, payload) => fake.fromPage({ cmd, ...payload });
const mdpiState = async () => (await store.getAllProviderState()).mdpi;
const paper = async () => (await store.getManuscripts())['mdpi:examples-1'];

suite('整体：后台', () => {
  test('账号保险箱：加密保存，读得回来，界面只看到打码的用户名', async () => {
    await vault.clearVault();
    equal(await vault.getCredential('mdpi'), null);
    equal((await send('saveCredential', { id: 'mdpi', username: 'someone@example.org', password: 'pw-1' })).ok, true);
    const got = await vault.getCredential('mdpi');
    equal([got.username, got.password], ['someone@example.org', 'pw-1']);
    const raw = JSON.stringify(chrome.storage.local.peek().vault);
    ok(!raw.includes('pw-1') && !raw.includes('someone'), '存储里不能有明文');
    equal((await send('credentials')).data, { mdpi: { username: 'som***@example.org', savedAt: got.savedAt } });
    equal((await send('saveCredential', { id: 'bank', username: 'a', password: 'b' })).ok, false);
  });

  test('网页（不是扩展自己的页面）发来的命令一律不理', async () => {
    equal(await fake.fromTab({ cmd: 'wipe' }, 99, 'https://evil.example/'), undefined);
    ok(await vault.getCredential('mdpi'), '账号还在');
  });

  test('启用 MDPI 后第一次查：入库，不弹通知，排好下一次', async () => {
    equal((await send('setEnabled', { id: 'mdpi', enabled: true })).ok, true);
    equal((await send('check', { id: 'mdpi' })).data, [{ id: 'mdpi', outcome: 'ok', message: '' }]);
    const ms = await paper();
    equal([ms.statusText, ms.stage, ms.active, ms.journal], ['Pending review', 'review', true, 'Examples']);
    equal(Object.keys(fake.notifications), []);
    const state = await mdpiState();
    equal([state.status, state.fails, state.running], ['ok', 0, 0]);
    ok(fake.alarms['litchi:tick'].when > Date.now() + 50 * 60000, '一小时后再查');
  });

  test('状态变了：弹通知，角标显示未读；标为已读后角标清掉', async () => {
    site.status = 'Pending major revisions';
    await send('check');
    const ms = await paper();
    equal([ms.stage, ms.unread, ms.history.length], ['revision', true, 2]);
    const note = Object.values(fake.notifications)[0];
    equal(note.title, 'Pending major revisions');
    ok(note.message.includes('原来是：Pending review'));
    await new Promise((r) => setTimeout(r, 50));
    equal(fake.badge.text, '1');
    await send('markRead', {});
    await new Promise((r) => setTimeout(r, 50));
    equal(fake.badge.text, '');
  });

  test('网站连不上：算网络问题，十分钟后重试，原有记录不动', async () => {
    site.down = true;
    equal((await send('check')).data[0].outcome, 'network');
    const state = await mdpiState();
    const wait = state.nextAt - Date.now();
    ok(wait > 9 * 60000 && wait < 11 * 60000, `应在约十分钟后重试，实际 ${Math.round(wait / 60000)} 分钟`);
    equal((await paper()).statusText, 'Pending major revisions');
    site.down = false;
  });

  test('登录失效：用保存的账号在后台重新登录，不开标签页', async () => {
    site.signedIn = false;
    site.posts = 0;
    const before = fake.opened.length;
    equal((await send('check')).data[0].outcome, 'ok');
    equal([site.posts, fake.opened.length - before, (await mdpiState()).auth.fails], [1, 0, 0]);
  });

  // 扮演登录标签页里的页面脚本：向后台要密码「提交」，密码不对时登录页会再出现、再要一次
  let typed = 0;
  function pageScript() {
    const timer = setInterval(async () => {
      for (const [id, tab] of fake.tabs) {
        const got = await fake.fromTab({ type: 'litchi:renewal', step: 'password' }, id, 'https://auth.mdpi.com/login');
        if (got?.password) {
          typed++;
          if (site.acceptPassword) {
            site.signedIn = true;
            tab.url = `${S}/user/manage_accounts`;
          }
        }
      }
    }, 150);
    return () => clearInterval(timer);
  }

  test('密码登录不上：先后台提交、再换标签页各试一次，然后停用这个账号', async () => {
    site.signedIn = false;
    site.acceptPassword = false;
    site.posts = 0;
    typed = 0;
    for (const id of Object.keys(fake.notifications)) delete fake.notifications[id];
    const stop = pageScript();
    equal((await send('check')).data[0].outcome, 'signed-out');
    equal([site.posts, typed], [1, 0], '第一轮：后台提交一次');
    equal((await send('check')).data[0].outcome, 'rejected');
    equal([site.posts, typed], [1, 1], '第二轮：换标签页填一次');
    equal((await send('check')).data[0].outcome, 'rejected');
    equal([site.posts, typed], [1, 1], '之后不再交密码');
    stop();
    equal(fake.tabs.size, 0, '没有留下标签页');
    // 手动查不发「需要登录」的提醒
    equal(Object.keys(fake.notifications).filter((id) => id.startsWith('login|')), []);
  });

  test('重新保存账号：从零算起，马上再试并恢复', async () => {
    site.acceptPassword = true;
    const stop = pageScript();
    await send('saveCredential', { id: 'mdpi', username: 'someone@example.org', password: 'pw-2' });
    await send('check'); // 等上面触发的那次查完
    stop();
    equal([(await mdpiState()).status, site.signedIn, fake.tabs.size], ['ok', true, 0]);
  });

  test('定时到点：查到期的平台；登录失效且没账号时提醒一次', async () => {
    await send('deleteCredential', { id: 'mdpi' });
    site.signedIn = false;
    await store.patchProviderState('mdpi', { nextAt: 0 });
    chrome.alarms.onAlarm.fire({ name: 'litchi:tick' });
    for (let i = 0; i < 100 && (await mdpiState()).status !== 'signed-out'; i++) await new Promise((r) => setTimeout(r, 100));
    const state = await mdpiState();
    equal([state.status, fake.tabs.size], ['signed-out', 0]);
    ok(fake.notifications['login|mdpi'], '发了需要登录的提醒');
    const wait = state.nextAt - Date.now();
    ok(wait > 11 * 3600000, '没账号：半天后再看');
    await new Promise((r) => setTimeout(r, 50));
    equal(fake.badge.text, '!');
  });

  test('你自己登录后打开网站：马上再查，提醒自动撤掉', async () => {
    site.signedIn = true;
    chrome.tabs.onUpdated.fire(7, { status: 'complete' }, { id: 7, url: `${S}/user/my_manuscripts/status` });
    for (let i = 0; i < 80 && (await mdpiState()).status !== 'ok'; i++) await new Promise((r) => setTimeout(r, 100));
    equal((await mdpiState()).status, 'ok');
    equal(fake.notifications['login|mdpi'], undefined);
  });

  test('添加和移除 AIP 期刊网站', async () => {
    equal((await send('addSite', { input: 'example.org' })).ok, false);
    site.down = true; // 让第一次查询立刻失败，这里只看配置
    equal((await send('addSite', { input: 'https://jap.peerx-press.org/cgi-bin/main.plex' })).data, { host: 'jap.peerx-press.org', id: 'aip:jap.peerx-press.org' });
    equal((await store.getSettings()).aipSites, ['jap.peerx-press.org']);
    await send('check', { id: 'aip:jap.peerx-press.org' });
    equal((await store.getAllProviderState())['aip:jap.peerx-press.org'].status, 'network');
    await send('removeSite', { host: 'jap.peerx-press.org' });
    equal([(await store.getSettings()).aipSites, (await store.getAllProviderState())['aip:jap.peerx-press.org']], [[], undefined]);
    // SciCloud 的期刊网站走同一个入口
    equal((await send('addSite', { input: 'https://www.scicloudcenter.com/LPE/author/coAuthored' })).data, { host: 'scicloudcenter.com/LPE', id: 'scicloud:LPE' });
    equal([(await store.getSettings()).scicloudSites, (await store.getSettings()).aipSites], [['LPE'], []]);
    equal((await send('saveCredential', { id: 'scicloud:LPE', username: 'a@example.org', password: 'pw' })).ok, true);
    await send('check', { id: 'scicloud:LPE' });
    await send('removeSite', { host: 'scicloudcenter.com/LPE' });
    equal([(await store.getSettings()).scicloudSites, (await store.getAllProviderState())['scicloud:LPE'], await vault.getCredential('scicloud:LPE')], [[], undefined, null]);
    equal((await send('removeSite', { host: 'nothing.example' })).ok, false);
    site.down = false;
  });

  test('Elsevier 追踪链接：查得到才加，入库不弹通知；审稿人交了意见才提醒；移除时记录一起删', async () => {
    for (const id of Object.keys(fake.notifications)) delete fake.notifications[id];
    await send('settings', { patch: { notify: true } });
    equal([(await send('addTrack', { input: 'https://track.authorhub.elsevier.com/' })).ok, (await send('addTrack', { input: `https://track.authorhub.elsevier.com/?uuid=${T2}` })).ok], [false, false]);
    equal((await store.getSettings()).elsevierTracks, [], '查不到的链接不加');
    equal((await send('addTrack', { input: `https://track.authorhub.elsevier.com/?uuid=${T1}` })).data, { ref: 'DEMO-D-26-00001', journal: 'Journal of Demonstrations' });
    equal((await send('addTrack', { input: T1 })).ok, false, '同一条不加两次');
    equal(net.calls.filter((c) => c.url.startsWith(T_API)).map((c) => c.credentials), ['omit', 'omit'], '公开接口不带 Cookie');
    const id = 'elsevier:DEMO-D-26-00001';
    let ms = (await store.getManuscripts())[id];
    equal([ms.provider, ms.stage, ms.active, ms.unread, ms.statusText], ['elsevier', 'review', true, undefined, 'Under Review（审稿人已接受 2，已审回 0）']);
    equal([(await store.getSettings()).elsevierTracks, (await store.getAllProviderState()).elsevier.data.refs, Object.keys(fake.notifications)], [[T1], { [T1]: id }, []]);

    equal((await send('check', { id: 'elsevier' })).data, [{ id: 'elsevier', outcome: 'ok', message: '' }]);
    equal(Object.keys(fake.notifications), [], '第一次定时查：没有变化，不提醒');
    tracker.completed = '1';
    await send('check', { id: 'elsevier' });
    ms = (await store.getManuscripts())[id];
    equal([ms.statusText, ms.unread, Object.values(fake.notifications).map((n) => n.title)], ['Under Review（审稿人已接受 2，已审回 1）', true, ['Under Review（审稿人已接受 2，已审回 1）']]);
    ok(!JSON.stringify(await store.read('log', [])).includes(T1), '完整的追踪编号不进日志');

    await send('removeTrack', { uuid: T1 });
    equal([(await store.getSettings()).elsevierTracks, (await store.getManuscripts())[id], (await store.getAllProviderState()).elsevier.data.refs], [[], undefined, {}]);
    equal((await send('check', { id: 'elsevier' })).data, [], '没有链接了：不再查');
    for (const key of Object.keys(fake.notifications)) delete fake.notifications[key];
  });

  test('Science：令牌从浏览器的 Cookie 里取，放进请求头；Cookie 没了就提醒登录', async () => {
    const TASKS = 'https://cts.sciencemag.org/scc/api/article/tasks/external';
    const before = net.respond;
    net.respond = (request) => (request.url === TASKS ? (request.headers.token === 'aaa.bbb.ccc' ? { json: [{ manuscriptNumber: 'abc1234', role: 'author', publicationName: 'Science Examples', articleTitle: 'A paper', articleStatus: 'Under Evaluation', articleUUID: 'u-1' }] } : { status: 401, json: { errorCode: 2 } }) : before(request));
    fake.cookies['https://cts.sciencemag.org/scc/|TOKEN'] = 'aaa.bbb.ccc';
    await send('setEnabled', { id: 'science', enabled: true });
    equal((await send('check', { id: 'science' })).data, [{ id: 'science', outcome: 'ok', message: '' }]);
    equal([(await store.getAllProviderState()).science.status, (await store.getManuscripts())['science:u-1']?.ref], ['ok', 'abc1234']);
    delete fake.cookies['https://cts.sciencemag.org/scc/|TOKEN'];
    await send('check', { id: 'science' });
    equal([(await store.getAllProviderState()).science.status, (await store.getManuscripts())['science:u-1']?.ref], ['signed-out', 'abc1234']);
    equal(JSON.stringify(await chrome.storage.local.get(null)).includes('aaa.bbb.ccc'), false, '令牌不落盘');
    // 定时查到没登录：这是常态，不发提醒
    await store.patchProviderState('science', { status: 'ok', nextAt: 0 });
    chrome.alarms.onAlarm.fire({ name: 'litchi:tick' });
    for (let i = 0; i < 100 && (await store.getAllProviderState()).science.status !== 'signed-out'; i++) await new Promise((r) => setTimeout(r, 100));
    equal([(await store.getAllProviderState()).science.status, fake.notifications['login|science']], ['signed-out', undefined]);
    // 你登录后页面只换了 # 后面的部分：也会马上再查
    fake.cookies['https://cts.sciencemag.org/scc/|TOKEN'] = 'aaa.bbb.ccc';
    chrome.tabs.onUpdated.fire(9, { url: 'https://cts.sciencemag.org/scc/#/home' }, { id: 9, url: 'https://cts.sciencemag.org/scc/#/home' });
    for (let i = 0; i < 80 && (await store.getAllProviderState()).science.status !== 'ok'; i++) await new Promise((r) => setTimeout(r, 100));
    equal((await store.getAllProviderState()).science.status, 'ok');
    await send('setEnabled', { id: 'science', enabled: false });
    net.respond = before;
  });

  test('主题：默认跟随系统，存得下浅色和深色，不认识的值不收', async () => {
    equal((await store.getSettings()).theme, 'auto');
    await send('settings', { patch: { theme: 'neon' } });
    equal((await store.getSettings()).theme, 'auto');
    await send('settings', { patch: { theme: 'dark' } });
    equal((await store.getSettings()).theme, 'dark');
    await send('settings', { patch: { theme: 'light' } });
    equal([(await store.getSettings()).theme, (await store.getSettings()).lang], ['light', 'auto'], '只改主题，不动别的设置');
    await send('settings', { patch: { theme: 'auto' } });
  });

  test('语言：设置里存得下，不认识的值不收；通知按设置的语言写', async () => {
    equal((await store.getSettings()).lang, 'auto');
    await send('settings', { patch: { lang: 'klingon' } });
    equal((await store.getSettings()).lang, 'auto');
    await send('settings', { patch: { lang: 'en' } });
    equal((await store.getSettings()).lang, 'en');
    await send('deleteCredential', { id: 'mdpi' });
    site.signedIn = false;
    await store.patchProviderState('mdpi', { status: 'ok', nextAt: 0 });
    chrome.alarms.onAlarm.fire({ name: 'litchi:tick' });
    for (let i = 0; i < 100 && (await mdpiState()).status !== 'signed-out'; i++) await new Promise((r) => setTimeout(r, 100));
    const note = fake.notifications['login|mdpi'];
    equal([note?.title, note?.message], ['MDPI needs you to sign in', 'Signed out of MDPI; please sign in at susy.mdpi.com once\nClick to open the sign-in page.']);
    equal((await mdpiState()).message, 'MDPI 的登录已失效，请在 susy.mdpi.com 登录一次', '存下来的还是原文，显示时才翻译');
    await send('settings', { patch: { lang: 'zh' } });
    site.signedIn = true;
    await send('check', { id: 'mdpi' });
    equal([(await mdpiState()).status, fake.notifications['login|mdpi']], ['ok', undefined]);
    const { setLang } = await import('../src/core/i18n.js');
    setLang('zh');
  });

  test('备份恢复：补回缺的稿件，不覆盖已有的，不认识的平台不收', async () => {
    const backup = {
      app: 'litchi',
      settings: { intervalMin: 120, notify: false, aipSites: [], elsevierTracks: [T1, 'not a link', T1] },
      enabled: { wiley: false, mdpi: true },
      manuscripts: {
        'mdpi:examples-1': { id: 'mdpi:examples-1', provider: 'mdpi', statusText: 'OLD' },
        'mdpi:examples-2': { id: 'mdpi:examples-2', provider: 'mdpi', statusText: 'Published', stage: 'published', active: false },
        'elsevier:DEMO-D-26-00001': { id: 'elsevier:DEMO-D-26-00001', provider: 'elsevier', statusText: 'Under Review', stage: 'review', active: true },
        'other:1': { id: 'other:1', provider: 'other' },
      },
    };
    equal((await send('restore', { backup })).data, { count: 2 });
    equal((await store.getSettings()).elsevierTracks, [T1], '追踪链接跟着备份回来');
    const all = await store.getManuscripts();
    equal([all['mdpi:examples-1'].statusText, all['mdpi:examples-2'].stage, all['other:1']], ['Pending major revisions', 'published', undefined]);
    equal([(await store.getSettings()).intervalMin, (await store.getSettings()).notify], [120, false]);
    equal((await send('restore', { backup: { app: 'something else' } })).ok, false);
  });
});

suite('整体：登录标签页', () => {
  const CRED = { username: 'u@example.org', password: 'pw' };
  const ask = (step, tabId, url) => fake.fromTab({ type: 'litchi:renewal', step }, tabId, url);

  test('不是登记过的标签页：什么都不给', () => {
    equal(tabMessage({ step: 'hello' }, { tab: { id: 12345 }, frameId: 0, url: 'https://auth.mdpi.com/login' }), { renewal: false });
    equal(tabMessage({ step: 'password' }, { tab: { id: 12345 }, frameId: 0, url: 'https://auth.mdpi.com/login' }), { renewal: false });
  });

  test('只在指定的登录网站给账号；密码只给一回；到了目标页就成功并关掉', async () => {
    const before = fake.nextTab;
    const running = renewInTab({ url: 'https://auth.mdpi.com/login', fill: 'https://auth.mdpi.com', credential: CRED, done: (url) => url.startsWith(S), timeout: 8000 });
    await new Promise((r) => setTimeout(r, 100));
    const tabId = before;
    equal(fake.tabs.get(tabId).active, false, '在后台打开，不抢焦点');
    equal(await ask('password', tabId, 'https://evil.example/login'), {}, '别的网站要不到');
    equal(await ask('hello', tabId, 'https://auth.mdpi.com/login'), { renewal: true, fill: true, reportSignedIn: false });
    equal(await ask('password', tabId, 'https://auth.mdpi.com/login'), { username: 'u@example.org', password: 'pw' });
    fake.tabs.get(tabId).url = `${S}/user/manage_accounts`;
    const result = await running;
    equal([result.ok, result.passwordSent, result.rejected, fake.tabs.has(tabId)], [true, true, false, false]);
  });

  test('交过密码后登录页又出现：不给第二次，立刻收场', async () => {
    const tabId = fake.nextTab;
    const running = renewInTab({ url: 'https://auth.mdpi.com/login', fill: 'https://auth.mdpi.com', credential: CRED, timeout: 8000 });
    await new Promise((r) => setTimeout(r, 100));
    await ask('password', tabId, 'https://auth.mdpi.com/login');
    equal(await ask('password', tabId, 'https://auth.mdpi.com/login'), {});
    const result = await running;
    equal([result.ok, result.reason, fake.tabs.has(tabId)], [false, 'repeated', false]);
  });

  test('超时：到点一定关掉标签页', async () => {
    const tabId = fake.nextTab;
    const result = await renewInTab({ url: 'https://wiley.scienceconnect.io/login', timeout: 2000 });
    equal([result.ok, result.reason, fake.tabs.has(tabId)], [false, 'timeout', false]);
  });

  test('后台中途被回收留下的标签页，下次启动时关掉', async () => {
    const tab = await chrome.tabs.create({ url: 'https://auth.mdpi.com/login', active: false });
    await chrome.storage.session.set({ renewals: [{ tabId: tab.id, windowId: null, until: 0 }] });
    await closeLeftovers();
    equal([fake.tabs.has(tab.id), (await chrome.storage.session.get('renewals')).renewals], [false, []]);
  });
});
