// 把整个后台（src/background.js）在假的 chrome 和假的网络上跑起来，从「设置页发命令」一路测到「存储和通知」。

import { installFakeChrome, installFakeFetch } from './fake-chrome.js';
import { equal, ok, suite, test } from './harness.js';

const fake = installFakeChrome();
const S = 'https://susy.mdpi.com';
const LOGIN_PAGE = `<form action="/login_check" method="post"><input type="email" name="_username"><input type="password" name="_password"><input type="hidden" name="_csrf_token" value="c"><input type="submit" value="Continue"></form>`;

// 一个假的 MDPI：能掉线，能改稿件状态，能决定密码对不对
const site = { signedIn: true, status: 'Pending review', acceptPassword: true, down: false, posts: 0, staleToken: false, refreshes: 0 };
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
  if (url === `${S}/user/ajax/refresh_api_jwt`) {
    if (!site.signedIn) return { status: 401, text: '/user/login' };
    site.refreshes++;
    site.staleToken = false;
    return { json: { token: 't2' } };
  }
  if (url.startsWith(`${S}/restapi/my_manuscript/list`)) {
    if (!site.signedIn) return { status: 403, json: { success: false } };
    if (site.staleToken) return { status: 401, json: { code: 401, message: 'Expired JWT Token' } };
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
  test('每个平台要保存的账号类型，保险箱都认（新加平台时忘了登记，这里会报出来）', async () => {
    const { allProviders } = await import('../src/providers/index.js');
    const ids = allProviders({ aipSites: ['jap.peerx-press.org'], scicloudSites: ['LPE'] }).flatMap((p) => p.credentialIds);
    equal([ids.includes('ieee'), ids.filter((id) => !vault.CREDENTIAL_ID.test(id))], [true, []]);
    equal((await send('saveCredential', { id: 'ieee', username: 'someone@example.org', password: 'pw-1' })).ok, true);
    equal((await vault.getCredential('ieee')).username, 'someone@example.org');
    equal((await send('deleteCredential', { id: 'ieee' })).ok, true);
    equal(await vault.getCredential('ieee'), null);
  });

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

  test('卡片的排法：存进设置里，乱七八糟的不收，null 恢复自动排列', async () => {
    equal((await store.getSettings()).cardLayout, null);
    await send('settings', { patch: { cardLayout: [['mdpi', 'wiley', 'mdpi', 7], ['ieee']] } });
    equal((await store.getSettings()).cardLayout, [['mdpi', 'wiley'], ['ieee']]);
    await send('settings', { patch: { notify: true } });
    equal((await store.getSettings()).cardLayout, [['mdpi', 'wiley'], ['ieee']], '改别的设置不动排法');
    await send('settings', { patch: { cardLayout: 'sideways' } });
    equal((await store.getSettings()).cardLayout, null);
    await send('settings', { patch: { cardLayout: [['wiley'], []] } });
    await send('settings', { patch: { cardLayout: null } });
    equal((await store.getSettings()).cardLayout, null);
  });

  test('字号：只收四档里的值，别的不动；存坏了的当成标准', async () => {
    equal((await store.getSettings()).textSize, 'normal');
    await send('settings', { patch: { textSize: 'larger' } });
    equal((await store.getSettings()).textSize, 'larger');
    await send('settings', { patch: { textSize: '200%' } });
    await send('settings', { patch: { notify: true } });
    equal((await store.getSettings()).textSize, 'larger', '不认识的值不收，改别的设置也不动它');
    await store.setSettings({ textSize: 7 });
    equal((await store.getSettings()).textSize, 'normal');
    await send('settings', { patch: { textSize: 'normal' } });
  });

  test('图标跟着浏览器的深浅色换：浅色黑猫，深色白猫；网页上的脚本发来的不算', async () => {
    const light = { 16: '/icons/16.png', 32: '/icons/32.png' };
    const dark = { 16: '/icons/dark/16.png', 32: '/icons/dark/32.png' };
    // 后台一醒来就问过 offscreen 文档
    for (let i = 0; i < 50 && !fake.icon; i++) await new Promise((r) => setTimeout(r, 20));
    equal(fake.icon, matchMedia('(prefers-color-scheme: dark)').matches ? dark : light);
    await fake.fromPage({ type: 'litchi:scheme', dark: true }, 'src/offscreen.html');
    equal(fake.icon, dark);
    await fake.fromTab({ type: 'litchi:scheme', dark: false }, 9, 'https://example.org/');
    equal(fake.icon, dark);
    await fake.fromPage({ type: 'litchi:scheme', dark: false }, 'src/offscreen.html');
    equal(fake.icon, light);
  });

  test('你自己登录后打开网站：马上再查，提醒自动撤掉', async () => {
    site.signedIn = true;
    chrome.tabs.onUpdated.fire(7, { status: 'complete' }, { id: 7, url: `${S}/user/my_manuscripts/status` });
    for (let i = 0; i < 80 && (await mdpiState()).status !== 'ok'; i++) await new Promise((r) => setTimeout(r, 100));
    equal((await mdpiState()).status, 'ok');
    equal(fake.notifications['login|mdpi'], undefined);
  });

  test('定时到点、接口令牌过期了：后台换一个接着查，不提醒、不开标签页，照常排下一次', async () => {
    site.staleToken = true;
    site.refreshes = 0;
    const opened = fake.opened.length;
    const before = (await mdpiState()).checkedAt;
    await store.patchProviderState('mdpi', { nextAt: 0 });
    chrome.alarms.onAlarm.fire({ name: 'litchi:tick' });
    for (let i = 0; i < 100 && ((await mdpiState()).checkedAt === before || (await mdpiState()).running); i++) await new Promise((r) => setTimeout(r, 100));
    const state = await mdpiState();
    equal([state.status, state.message, site.refreshes, fake.opened.length - opened, fake.notifications['login|mdpi']], ['ok', '', 1, 0, undefined]);
    const wait = state.nextAt - Date.now();
    ok(wait > 50 * 60000 && wait < 70 * 60000, `按查询间隔排下一次，实际 ${Math.round(wait / 60000)} 分钟`);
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
    equal((await send('restore', { backup })).data, { count: 2, people: 0 });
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

suite('整体：账号导出和常用作者信息', () => {
  test('导出账号：加密文件里没有明文，清空以后导得回来；口令不对、文件被改过都打不开', async () => {
    const before = await vault.listCredentials();
    await vault.clearVault();
    await send('saveCredential', { id: 'mdpi', username: 'someone@example.org', password: 'pw-MDPI-1' });
    await send('saveCredential', { id: 'aip:jap.peerx-press.org', username: 'author1', password: '=0012 pw' });
    equal((await send('exportAccounts', { passphrase: 'short' })).ok, false, '口令太短');
    equal(await fake.fromTab({ cmd: 'exportAccountsPlain' }, 99, 'https://evil.example/'), undefined, '网页要不到');
    equal(await fake.fromTab({ cmd: 'exportAccounts', passphrase: 'correct horse battery' }, 99, 'https://evil.example/'), undefined);
    const { file, count } = (await send('exportAccounts', { passphrase: 'correct horse battery' })).data;
    const raw = JSON.stringify(file);
    equal([count, file.app, file.kind, raw.includes('pw-MDPI-1'), raw.includes('someone'), raw.includes('author1')], [2, 'litchi', 'accounts', false, false, false]);

    // 换了一台电脑：保险箱是空的，钥匙也是新的
    await vault.clearVault();
    equal((await send('importAccounts', { file, passphrase: 'wrong passphrase' })).error, '打不开：口令不对，或者文件被改过');
    equal((await send('importAccounts', { file: { ...file, kdf: { ...file.kdf, iterations: 100000 } }, passphrase: 'correct horse battery' })).ok, false);
    equal((await send('importAccounts', { file: { app: 'litchi', manuscripts: {} }, passphrase: 'correct horse battery' })).error, '这不是 Litchi 导出的账号文件');
    equal(await vault.listCredentials(), []);
    equal((await send('importAccounts', { file, passphrase: 'correct horse battery' })).data, { added: 2, updated: 0, kept: 0, skipped: 0 });
    const back = await vault.getCredential('aip:jap.peerx-press.org');
    equal([back.username, back.password], ['author1', '=0012 pw']);

    // 本机后来改过密码：再导入旧文件，不能把新的盖掉
    await send('saveCredential', { id: 'mdpi', username: 'someone@example.org', password: 'pw-MDPI-2' });
    equal((await send('importAccounts', { file, passphrase: 'correct horse battery' })).data, { added: 0, updated: 0, kept: 2, skipped: 0 });
    equal((await vault.getCredential('mdpi')).password, 'pw-MDPI-2');
    // 反过来：文件比本机新，用文件里的；不认识的、缺密码的跳过
    const merged = await vault.mergeCredentials([{ id: 'mdpi', username: 'new@example.org', password: 'pw-MDPI-3', savedAt: Date.now() + 5 }, { id: 'bank', username: 'a', password: 'b' }, { id: 'wiley', username: 'w', password: '' }, null]);
    equal([merged.added, merged.updated, merged.kept, merged.skipped, merged.ids, (await vault.getCredential('mdpi')).username], [0, 1, 0, 3, ['mdpi'], 'new@example.org']);

    // 明文清单：密码原样给出来，运行记录里记一笔，但记录里没有密码
    const plain = (await send('exportAccountsPlain')).data.accounts;
    const mdpi = plain.find((account) => account.id === 'mdpi');
    equal([plain.length, mdpi.site, /mdpi\.com/.test(mdpi.url), mdpi.username, mdpi.password, plain.find((account) => account.id !== 'mdpi').password], [2, 'MDPI', true, 'new@example.org', 'pw-MDPI-3', '=0012 pw']);
    const lines = await store.read('log', []);
    equal([lines.some((line) => line.level === 'warn' && line.message === '导出了 2 个保存的账号（明文清单）'), JSON.stringify(lines).includes('pw-MDPI'), JSON.stringify(lines).includes('0012')], [true, false, false]);

    await vault.clearVault();
    equal((await send('exportAccounts', { passphrase: 'correct horse battery' })).error, '还没有保存任何账号');
    await vault.mergeCredentials(before);
    equal((await vault.listCredentials()).map((c) => c.id), before.map((c) => c.id), '别的测试存的账号放回去');
  });

  test('常用作者信息：加、改、挪、删；网页碰不到；备份恢复时不重复加', async () => {
    const people = await import('../src/core/people.js');
    const names = async () => (await people.getPeople()).map((person) => person.name);
    await chrome.storage.local.remove('people');
    const a = (await send('savePerson', { person: { name: '  Zhang   San ', email: 'zs@example.org', affiliation: 'School of Examples, Example University', junk: 1 } })).data;
    equal([a.name, a.email, a.junk, /^p\w+$/.test(a.id)], ['Zhang San', 'zs@example.org', undefined, true]);
    const b = (await send('savePerson', { person: { name: 'Li Si', email: 'ls@example.org' } })).data;
    equal((await send('savePerson', { person: { name: ' ', email: '' } })).error, '姓名、邮箱、单位至少填一项');
    await send('savePerson', { person: { ...a, note: '0000-0000-0000-0000' } });
    equal((await people.getPeople()).map((person) => [person.name, person.note]), [['Zhang San', '0000-0000-0000-0000'], ['Li Si', '']], '带着编号来是改，不是再加一个');
    await send('movePerson', { id: b.id, to: 0 });
    await send('movePerson', { id: b.id, to: 0 });
    equal(await names(), ['Li Si', 'Zhang San'], '已经在那儿了就不动');
    const c = (await send('savePerson', { person: { name: 'Sun Qi' } })).data;
    await send('movePerson', { id: b.id, to: 2 });
    equal(await names(), ['Zhang San', 'Sun Qi', 'Li Si'], '挪到第几个就是第几个，别的人顺着让位');
    await send('movePerson', { id: c.id, to: 99 });
    await send('movePerson', { id: c.id, to: 'top' });
    await send('movePerson', { id: 'nobody', to: 0 });
    equal(await names(), ['Zhang San', 'Li Si', 'Sun Qi'], '比末尾还大就放到末尾；不是整数、不认识的人不动');
    await send('movePerson', { id: b.id, to: -5 });
    await send('deletePerson', { id: c.id });
    equal(await names(), ['Li Si', 'Zhang San']);
    equal(await fake.fromTab({ cmd: 'deletePerson', id: a.id }, 99, 'https://evil.example/'), undefined);
    equal((await names()).length, 2);

    const backup = { app: 'litchi', manuscripts: {}, people: [{ id: 'old', name: 'zhang san', email: 'ZS@example.org', affiliation: 'School of Examples, Example University', note: '0000-0000-0000-0000' }, { id: b.id, name: 'Zhao Liu' }, { name: 'Wang Wu', email: 'ww@example.org' }, 'junk', { name: '' }] };
    equal((await send('restore', { backup })).data, { count: 0, people: 2 });
    const all = await people.getPeople();
    equal([all.map((person) => person.name), new Set(all.map((person) => person.id)).size], [['Li Si', 'Zhang San', 'Zhao Liu', 'Wang Wu'], 4]);
    equal((await send('restore', { backup })).data.people, 0, '再恢复一次，一个也不多');

    await send('deletePerson', { id: b.id });
    equal(await names(), ['Zhang San', 'Zhao Liu', 'Wang Wu']);
    await chrome.storage.local.remove('people');
  });

  test('常用作者信息：一次导入一批；已有的、重复的不再加，满了就停，网页碰不到', async () => {
    const people = await import('../src/core/people.js');
    await chrome.storage.local.remove('people');
    await send('savePerson', { person: { name: 'Li Si', email: 'ls@example.org' } });
    const batch = people.peopleFromTable('姓名,邮箱,单位\nZhang San,zs@example.org,Example University\nli si,LS@example.org,\nZhang San,zs@example.org,Example University\n,,\nWang Wu,,Example Institute\n');
    equal(await fake.fromTab({ cmd: 'importPeople', people: batch }, 99, 'https://evil.example/'), undefined);
    equal((await send('importPeople', { people: batch })).data, { added: 2, same: 2, over: 0 });
    const all = await people.getPeople();
    equal([all.map((person) => person.name), new Set(all.map((person) => person.id)).size], [['Li Si', 'Zhang San', 'Wang Wu'], 3]);
    equal((await send('importPeople', { people: batch })).data, { added: 0, same: 4, over: 0 }, '再导一次，一个也不多');
    equal((await send('importPeople', { people: 'junk' })).data, { added: 0, same: 0, over: 0 });

    const many = Array.from({ length: people.MAX_PEOPLE }, (_, i) => ({ name: `Author ${i}`, email: `a${i}@example.org` }));
    equal((await send('importPeople', { people: many })).data, { added: people.MAX_PEOPLE - 3, same: 0, over: 3 });
    equal((await people.getPeople()).length, people.MAX_PEOPLE);
    const lines = (await chrome.storage.local.get('log')).log.map((entry) => entry.message).filter((text) => text.includes('从表格文件导入了'));
    equal([lines.length, lines.some((text) => /example\.org|Zhang|Author/.test(text))], [2, false], '记录里只有个数，没有是谁');
    await chrome.storage.local.remove('people');
  });
});
