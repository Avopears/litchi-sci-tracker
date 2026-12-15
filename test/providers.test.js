import { aipPage } from '../src/parse/aip.js';
import { fillLogin, loginForm } from '../src/parse/forms.js';
import { aipSite, normalizeAipHost } from '../src/providers/aip.js';
import { elsevier, trackId } from '../src/providers/elsevier.js';
import ieee, { summaryToManuscript } from '../src/providers/ieee.js';
import { normalizeScicloudCode, scicloudSite } from '../src/providers/scicloud.js';
import science, { taskToManuscript } from '../src/providers/science.js';
import springer from '../src/providers/springer.js';
import { scicloudPage } from '../src/parse/scicloud.js';
import { springerPage } from '../src/parse/springer.js';
import { network } from '../src/core/errors.js';
import { merge } from '../src/core/merge.js';
import { allProviders, enabledProviders, isEnabled } from '../src/providers/index.js';
import { mdpiTables } from '../src/parse/mdpi.js';
import mdpi, { combine, fullerTitle, rowToManuscript } from '../src/providers/mdpi.js';
import { opticaPage } from '../src/parse/optica.js';
import optica from '../src/providers/optica.js';
import { resolveStage } from '../src/core/stage.js';
import wiley, { cardsToManuscripts, cardToManuscript } from '../src/providers/wiley.js';
import { fakeEnv } from './fake-env.js';
import { equal, html, ok, suite, test, throws } from './harness.js';

// 下面的页面和接口数据都是按各网站的结构自己编的，不含任何真实稿件。

// ---------- 登录表单 ----------

const MDPI_LOGIN = `<html><body><form action="/login_check" method="post">
  <input type="email" id="username" name="_username" required>
  <input type="password" id="password" name="_password" required>
  <input type="hidden" name="_target_path" value="https://auth.mdpi.com/authorize?client_id=abc">
  <input type="submit" value="Continue">
  <input type="hidden" name="_csrf_token" value="csrf-1">
</form></body></html>`;

const AIP_LOGIN = `<html><head><title>Journal of Examples</title><base href="https://jap.peerx-press.org/"></head><body>
<form action="https://jap.peerx-press.org/cgi-bin/main.plex" method="POST">
  <input type="hidden" name="form_type" value="login_results">
  <input type="hidden" name="j_id" value="1">
  <input type="hidden" name="ms_id_key" value="k0">
  <input type="text" id="login" name="login">
  <input type="password" id="password" name="password">
  <input type="checkbox" name="remember" value="1">
  <input type="submit" id="submit_login" name="submit_action" value="Login">
  <input type="hidden" name="redirect_to_dna" value="">
</form>
<a href="cgi-bin/main.plex?form_type=home">Home</a>
<a href="cgi-bin/main.plex?form_type=email_passwd">Forgot password</a>
</body></html>`;

const CRED = { username: 'me@example.org', password: 'pw-123' };

suite('登录表单', () => {
  test('MDPI：字段、提交地址', () => {
    const form = loginForm(html(MDPI_LOGIN), 'https://auth.mdpi.com/login');
    equal([form.action, form.method, form.userField, form.passField, form.submit], ['https://auth.mdpi.com/login_check', 'post', '_username', '_password', null]);
    equal(fillLogin(form, CRED), [
      ['_username', 'me@example.org'],
      ['_password', 'pw-123'],
      ['_target_path', 'https://auth.mdpi.com/authorize?client_id=abc'],
      ['_csrf_token', 'csrf-1'],
    ]);
  });
  test('AIP：带上隐藏字段和登录按钮，没勾的复选框不带', () => {
    const form = loginForm(html(AIP_LOGIN), 'https://jap.peerx-press.org/cgi-bin/main.plex?form_type=home');
    equal([form.action, form.method, form.userField, form.passField], ['https://jap.peerx-press.org/cgi-bin/main.plex', 'post', 'login', 'password']);
    equal(fillLogin(form, CRED), [
      ['form_type', 'login_results'],
      ['j_id', '1'],
      ['ms_id_key', 'k0'],
      ['login', 'me@example.org'],
      ['password', 'pw-123'],
      ['redirect_to_dna', ''],
      ['submit_action', 'Login'],
    ]);
  });
  test('没有密码框的页面：null', () => equal(loginForm(html('<form><input name="q"></form>'), 'https://x.example/'), null));
});

// ---------- Wiley ----------

const W = 'https://authors.wiley.com/dashboard';
const date = (label, value) => ({ label, dateValue: { text: '{0}', variables: [{ type: 'date-time', value }] } });
const CARDS = {
  content: [
    {
      submissionId: 'sub-1',
      manuscriptId: 'ADMA-2026-001',
      journalId: 'adma',
      title: { text: 'Paper one', variables: [{ type: 'link', value: 'https://wiley.atyponrex.com/submission/sub-1' }] },
      cardState: { name: 'Under Review', status: 'InProgress' },
      sourceSystem: 'rex',
      dates: [date('Submitted', '2026-11-01T08:00:00Z'), date('Updated', '2026-11-20T08:00:00Z')],
      modifiedAt: '2026-11-21T08:00:00Z',
    },
    { submissionId: 'sub-2', journalId: 'adma', title: { text: 'Still writing' }, cardState: { name: 'Draft', status: 'InProgress' }, sourceSystem: 'rex' },
    {
      submissionId: 'sub-3',
      manuscriptId: 'SMLL-2025-900',
      journalId: 'smll',
      title: { text: 'Paper three', variables: [{ type: 'link', value: 'javascript:alert(1)' }] },
      cardState: { name: 'Licence signed', status: 'Finished' },
      sourceSystem: 'AS',
    },
  ],
  journalInfoList: [
    { journalId: 'adma', publicationName: 'Advanced Examples' },
    { journalId: 'smll', publicationName: 'Small Examples' },
  ],
};
const ERROR_PAGE = { url: `${W}/error`, text: '<html>500 - Internal Server Error</html>' };

suite('Wiley', () => {
  test('卡片 → 稿件：草稿不算', () => {
    const list = cardsToManuscripts(CARDS);
    equal(list.map((m) => m.id), ['wiley:sub-1', 'wiley:sub-3']);
    const [one, three] = list;
    equal([one.journal, one.ref, one.title, one.statusText, one.active, one.stageHint], ['Advanced Examples', 'ADMA-2026-001', 'Paper one', 'Under Review', undefined, undefined]);
    equal([one.submittedAt, one.updatedAt, one.url], [Date.UTC(2026, 10, 1, 8), Date.UTC(2026, 10, 21, 8), 'https://wiley.atyponrex.com/submission/sub-1']);
    equal([three.active, three.stageHint, three.url], [undefined, 'production', W], '不是 https 网址的链接不用');
  });

  test('粗分类：Closed 才算稿件结束；Finished 只是这一步做完了', () => {
    const card = (name, status, dates = []) => cardToManuscript({ submissionId: 's', manuscriptId: 'M-1', cardState: { name, status }, sourceSystem: 'rex', dates });
    const active = (ms) => ms.active ?? !['published', 'rejected', 'withdrawn'].includes(resolveStage(ms));
    equal(active(card('Rejected', 'Closed')), false);
    equal(active(card('Editor Assignment in Progress', 'InProgress')), true);
    equal(active(card('Submitted', 'Finished', [date('Submitted', '2026-11-27T08:00:00Z')])), true, '已提交、在编辑部：还在进行');
    equal(active(card('Published', 'Finished')), false, '文字说已发表');
  });

  test('交上去的是修改稿（有 Revised 日期的 Submitted）：算进行中，阶段是编辑处理', () => {
    const ms = cardToManuscript({
      submissionId: 's',
      manuscriptId: 'M-2',
      cardState: { name: 'Submitted', status: 'Finished' },
      sourceSystem: 'rex',
      dates: [date('Revised', '2026-10-09T08:00:00Z'), date('Started', '2026-10-08T08:00:00Z')],
      modifiedAt: '2026-10-12T08:00:00Z',
    });
    equal([ms.statusText, ms.stage, ms.active, ms.extra.revised, ms.submittedAt], ['Submitted', 'editor', undefined, true, undefined]);
    const first = cardToManuscript({ submissionId: 's', cardState: { name: 'Submitted', status: 'Finished' }, dates: [date('Submitted', '2026-11-27T08:00:00Z')] });
    equal([first.stage, first.extra.revised], [undefined, undefined], '第一次投稿不算');
  });

  test('已登录：一次请求就拿到', async () => {
    const env = fakeEnv(({ url }) => (url === `${W}/api/v2/cards` ? { json: CARDS } : undefined));
    const out = await wiley.fetchAll(env);
    equal([out.manuscripts.length, out.complete, env.calls.length, env.tabs.length], [2, true, 1, 0]);
  });

  test('登录失效：后台走一遍登录跳转就恢复，不开标签页', async () => {
    const env = fakeEnv(({ url, n }) => {
      if (url === `${W}/api/v2/cards`) return n === 1 ? ERROR_PAGE : { json: CARDS };
      if (url === `${W}/api/v1/auth/session`) return { json: { isAuthenticated: false } };
      if (url.startsWith(`${W}/api/v1/auth/login`)) return { url: `${W}`, text: '<html>dashboard</html>' };
      return undefined;
    });
    const out = await wiley.fetchAll(env);
    equal([out.manuscripts.length, env.tabs.length], [2, 0]);
  });

  test('后台恢复不了：开标签页，只允许在统一登录网站填账号', async () => {
    let signedIn = false;
    const env = fakeEnv(
      ({ url }) => {
        if (url === `${W}/api/v2/cards`) return signedIn ? { json: CARDS } : ERROR_PAGE;
        if (url === `${W}/api/v1/auth/session`) return { json: { isAuthenticated: signedIn } };
        if (url.startsWith(`${W}/api/v1/auth/login`)) return { url: 'https://wiley.scienceconnect.io/login', text: '<html>login</html>' };
        return undefined;
      },
      { tab: () => (signedIn = true) },
    );
    const out = await wiley.fetchAll(env);
    equal(out.manuscripts.length, 2);
    equal([env.tabs.length, env.tabs[0].fill], [1, 'https://wiley.scienceconnect.io']);
    equal([env.tabs[0].done(`${W}`), env.tabs[0].done(`${W}/error`), env.tabs[0].done('https://wiley.scienceconnect.io/login')], [true, false, false]);
  });

  test('标签页也没登录上：报登录失效', async () => {
    const env = fakeEnv(({ url }) => {
      if (url === `${W}/api/v2/cards`) return ERROR_PAGE;
      if (url === `${W}/api/v1/auth/session`) return { json: { isAuthenticated: false } };
      return { url: 'https://wiley.scienceconnect.io/login', text: '' };
    });
    await throws(() => wiley.fetchAll(env), 'signed-out');
  });

  test('明明登录着，接口却不对：报改版，而不是让你去登录', async () => {
    const env = fakeEnv(({ url }) => {
      if (url === `${W}/api/v2/cards`) return { status: 403, text: 'Forbidden' };
      if (url === `${W}/api/v1/auth/session`) return { json: { isAuthenticated: true } };
      return undefined;
    });
    await throws(() => wiley.fetchAll(env), 'changed');
    equal(env.tabs.length, 0);
  });

  test('只取到一部分：标记为没查全', async () => {
    const env = fakeEnv(() => ({ status: 206, json: { ...CARDS, affectedSystem: ['AS'] } }));
    const out = await wiley.fetchAll(env);
    equal([out.complete, out.warnings.length], [false, 1]);
  });
});

// ---------- MDPI ----------

const S = 'https://susy.mdpi.com';
const D = `${S}/user/myprofile`;
const CO = `${S}/user/manuscripts/co-authored`;
const cell = (items, tag = 'td') => items.map((c) => `<${tag}>${c}</${tag}>`).join('');
// Dashboard：所有进行中的稿件。examples-100 是自己投的（接口里也有），coauth-200 是共同作者的
const DASH_HTML = `<html><script>var cfg = { susy_csrf_token: 'csrf-9' };</script><h1>Author Dashboard</h1>
<div class="user_box"><span>Papers in progress</span><div class="content"><table>
<thead><tr>${cell(['Manuscript-ID', 'Title', 'Section/Special Issue/Topic', 'Status', 'Submission Date'], 'th')}</tr></thead>
<tbody>
<tr>${cell(['<a href="/user/manuscripts/review_info/abc">examples-100</a>', 'A new thing', 'S: Things', 'Pending review', '2026-11-02'])}</tr>
<tr>${cell(['<a href="/user/manuscripts/review_info/def">coauth-200</a>', 'Shared paper', 'S: Circuits', 'Pending major revision', '2026-11-09'])}</tr>
</tbody></table></div></div></html>`;
// 共同作者页：多一列期刊名；每行后面的格子里才有详情链接。coauth-150 已经发表，Dashboard 上没有
const CO_HTML = `<html><h1>Co-Authored Manuscripts</h1><div class="content"><table>
<thead><tr>${cell(['Manuscript-ID', 'Journal', 'Section / Special Issue', 'Title', 'Status', 'Submission Date', '', ''], 'th')}</tr></thead>
<tbody>
<tr class="manuscript-status-table">${cell(['coauth-200 <a href="/user/manuscript/author_biography/def">B</a>', 'Coauthored Letters', 'Circuits', 'Shared paper', 'Pending major revision', '2026-11-09 08:50:08', '<a href="/user/manuscripts/review_info/def"></a>', ''])}</tr>
<tr class="manuscript-status-table">${cell(['coauth-150', 'Coauthored Letters', '', 'Earlier shared paper', 'Website online', '2025-03-01 10:00:00', '<a href="/user/manuscripts/review_info/ghi"></a>', ''])}</tr>
</tbody></table></div></html>`;
const LIST_PAGE = { text: DASH_HTML };
const ALL_IDS = ['mdpi:examples-100', 'mdpi:coauth-200', 'mdpi:coauth-150', 'mdpi:examples-050', 'mdpi:examples-070'];
const rows = {
  under_processing: [{ ms_id: 'examples-100', title: 'A <i>new</i> thing', journal: 'Examples', submission_date: '2026-11-02', status: 'Pending review', view_url: '/user/manuscripts/review_info/abc' }],
  published: [{ ms_id: 'examples-050', title: 'Old paper', journal: 'Examples', submission_date: '2025-01-02', status: 'Website online', doi: '10.0000/x' }],
  rejected: [{ ms_id: 'examples-070', title: 'Sad paper', journal: 'Examples', status: 'Processing finished' }],
};
const listReply = (url) => {
  const type = new URL(url).searchParams.get('status_type');
  return { json: { success: true, data: { results: rows[type], count: rows[type].length } } };
};

/** 一个会掉线、能登录的假 MDPI。 */
function fakeMdpi({ signedIn = true, loginResult = 'ok', loginPage = MDPI_LOGIN } = {}) {
  const site = { signedIn, posts: [] };
  site.respond = ({ url, method, form }) => {
    if (url === D) return site.signedIn ? LIST_PAGE : { url: 'https://auth.mdpi.com/login', text: loginPage };
    if (url === CO) return site.signedIn ? { text: CO_HTML } : { url: 'https://auth.mdpi.com/login', text: loginPage };
    if (url === `${S}/user/ajax/get_api_jwt`) return site.signedIn ? { json: { token: 'jwt-1' } } : { status: 401, text: '/user/login' };
    if (url.startsWith(`${S}/restapi/my_manuscript/list`)) return site.signedIn ? listReply(url) : { status: 403, json: { success: false, message: 'Access Denied.' } };
    if (url === `${S}/user/login`) return { url: 'https://auth.mdpi.com/login', text: loginPage };
    if (method === 'POST') {
      site.posts.push({ url, form });
      if (loginResult === 'ok') {
        site.signedIn = true;
        return { url: `${S}/user/manage_accounts`, text: '<html>welcome</html>' };
      }
      const note = loginResult === 'wrong' ? '<div class="alert">Invalid credentials.</div>' : '';
      return { url: 'https://auth.mdpi.com/login', text: note + loginPage };
    }
    return undefined;
  };
  return site;
}

suite('MDPI', () => {
  test('接口里的一行 → 稿件：所在列表决定是否进行中', () => {
    const live = rowToManuscript(rows.under_processing[0], 'under_processing');
    equal([live.id, live.title, live.active, live.stageHint, live.url], ['mdpi:examples-100', 'A new thing', undefined, undefined, `${S}/user/manuscripts/review_info/abc`]);
    const dead = rowToManuscript(rows.rejected[0], 'rejected');
    equal([dead.active, dead.stageHint, dead.url], [false, 'rejected', '']);
    equal(rowToManuscript({ ms_id: 'a-1', view_url: 'https://evil.example/x' }, 'published').url, '', '别的网站的链接不用');
  });

  test('Dashboard 的表：按表头找列，没有期刊列', () => {
    const p = mdpiTables(html(DASH_HTML), D);
    equal([p.recognised, p.idsOnPage, p.more], [true, 2, false]);
    equal(p.rows[1], { msId: 'coauth-200', journal: '', section: 'S: Circuits', title: 'Shared paper', status: 'Pending major revision', submitted: '2026-11-09', url: `${S}/user/manuscripts/review_info/def` });
  });

  test('共同作者页的表：列的位置不同，链接在后面的格子里', () => {
    const p = mdpiTables(html(CO_HTML), CO);
    equal([p.recognised, p.idsOnPage, p.rows.length], [true, 2, 2]);
    equal(p.rows[0], { msId: 'coauth-200', journal: 'Coauthored Letters', section: 'Circuits', title: 'Shared paper', status: 'Pending major revision', submitted: '2026-11-09 08:50:08', url: `${S}/user/manuscripts/review_info/def` });
  });

  test('页面上没有稿件表：一个稿件号都没有算「确实没有」，有稿件号却没认出表算「没认出」', () => {
    equal(mdpiTables(html('<h1>Co-Authored Manuscripts</h1><p>Nothing here.</p>'), CO).recognised, true);
    equal(mdpiTables(html('<div>examples-1234567 Pending review</div>'), CO).recognised, false);
  });

  test('共同作者页把长标题截短了：留 Dashboard 上完整的；只有截短的就用截短的；以前见过完整的接着用', async () => {
    const full = 'A long title about VO₂ thin films that the co-authored page cuts off after sixty characters';
    const cut = `${full.slice(0, 60).trim()} ...`;
    equal([fullerTitle(full, cut), fullerTitle(cut, full), fullerTitle('', cut), fullerTitle(full, ''), fullerTitle('Another paper entirely', cut), fullerTitle(full, 'A new title')], [full, full, cut, full, cut, 'A new title']);
    const row = (title) => ({ id: 'mdpi:a-1', ref: 'a-1', title, statusText: 'Under review' });
    equal(combine([row(full)], [{ ...row(cut), journal: 'Alpha' }], []).map((m) => [m.title, m.journal]), [[full, 'Alpha']]);
    equal(combine([], [row(cut)], [])[0].title, cut);
    // 整个流程：Dashboard 给完整的，共同作者页给截短的
    const table = (heads, cells) => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr></tbody></table>`;
    const pages = (dashboardTitle) => ({ url }) => {
      if (url.endsWith('/user/myprofile')) return { text: `<script>susy_csrf_token: 'c'</script>${dashboardTitle ? table(['Manuscript-ID', 'Title', 'Status', 'Submission Date'], ['alpha-1234567', dashboardTitle, 'Under review', '2026-12-01']) : ''}` };
      if (url.endsWith('/user/ajax/get_api_jwt')) return { json: { token: 't' } };
      if (url.includes('/restapi/my_manuscript/list')) return { json: { success: true, data: { results: [], count: 0 } } };
      if (url.endsWith('/user/manuscripts/co-authored')) return { text: table(['Manuscript-ID', 'Journal', 'Title', 'Status', 'Submission Date'], ['alpha-1234567', 'Alpha', cut, 'Under review', '2026-12-01']) };
    };
    const first = await mdpi.fetchAll(fakeEnv(pages(full)));
    equal(first.manuscripts.map((m) => [m.title, m.journal]), [[full, 'Alpha']]);
    // 后来不在 Dashboard 上了（结束了）：记得的完整标题接着用；从没见过完整的就只能用截短的
    equal((await mdpi.fetchAll(fakeEnv(pages(''), { known: first.manuscripts }))).manuscripts[0].title, full);
    equal((await mdpi.fetchAll(fakeEnv(pages('')))).manuscripts[0].title, cut);
  });

  test('几处合并：后面的来源补充前面的，空字段不覆盖；都没给期刊名时用稿件号前缀', () => {
    const merged = combine(
      [{ id: 'mdpi:a-1', ref: 'a-1', journal: '', title: 'T', statusText: 'Old', url: '' }],
      [{ id: 'mdpi:a-1', ref: 'a-1', journal: 'Alpha', title: '', statusText: 'New', active: false }],
      [{ id: 'mdpi:electronics-9', ref: 'electronics-9', journal: '', statusText: 'X', url: '' }],
    );
    equal(merged.map((m) => [m.journal, m.title, m.statusText, m.active, m.url]), [
      ['Alpha', 'T', 'New', false, D],
      ['Electronics', undefined, 'X', undefined, D],
    ]);
  });

  test('已登录：接口、Dashboard、共同作者页合起来才全', async () => {
    const site = fakeMdpi();
    const env = fakeEnv(site.respond);
    const out = await mdpi.fetchAll(env);
    equal(out.manuscripts.map((m) => m.id), ALL_IDS);
    const api = env.calls.find((c) => c.url.includes('/restapi/'));
    equal([api.headers['susy-auth-token'], api.headers['susy-csrf-token']], ['Bearer jwt-1', 'csrf-9']);
    equal([out.complete, out.warnings, site.posts.length, env.tabs.length], [true, [], 0, 0]);
    const by = Object.fromEntries(out.manuscripts.map((m) => [m.ref, m]));
    // 共同作者稿件：接口里没有，状态来自页面，期刊名来自共同作者页
    equal([by['coauth-200'].journal, by['coauth-200'].statusText, by['coauth-200'].url, by['coauth-200'].active], ['Coauthored Letters', 'Pending major revision', `${S}/user/manuscripts/review_info/def`, undefined]);
    equal([by['coauth-150'].statusText, by['coauth-150'].title], ['Website online', 'Earlier shared paper']);
    // 自己投的稿件：接口的数据优先
    equal([by['examples-100'].journal, by['examples-100'].title, by['examples-050'].active, by['examples-070'].stageHint], ['Examples', 'A new thing', false, 'rejected']);
    equal(env.calls.filter((c) => c.url === D).length, 1, 'Dashboard 只请求一次，既验登录又读表');
  });

  test('共同作者页读不到：其余照常，这次算没查全', async () => {
    const site = fakeMdpi();
    const env = fakeEnv((r) => (r.url === CO ? { url: 'https://auth.mdpi.com/login', text: MDPI_LOGIN } : site.respond(r)));
    const out = await mdpi.fetchAll(env);
    equal([out.manuscripts.length, out.complete, out.warnings.length], [4, false, 1]);
  });

  test('登录失效：用保存的账号在后台登录，密码只发给 auth.mdpi.com', async () => {
    const site = fakeMdpi({ signedIn: false });
    const env = fakeEnv(site.respond, { credential: CRED });
    const out = await mdpi.fetchAll(env);
    equal(out.manuscripts.length, 5);
    equal([site.posts.length, site.posts[0].url, env.tabs.length], [1, 'https://auth.mdpi.com/login_check', 0]);
    equal(Object.fromEntries(site.posts[0].form)._password, 'pw-123');
    ok(env.calls.every((c) => !c.form || new URL(c.url).origin === 'https://auth.mdpi.com'), '表单只发往登录网站');
  });

  test('稿件页能打开、但令牌接口说没登录：也走恢复，而不是直接失败', async () => {
    const site = fakeMdpi({ signedIn: false });
    const base = site.respond;
    site.respond = (request) => (request.url === D ? LIST_PAGE : base(request));
    const env = fakeEnv((r) => site.respond(r), { credential: CRED });
    const out = await mdpi.fetchAll(env);
    equal([out.manuscripts.length, site.posts.length], [5, 1]);
  });

  test('网站说密码不对：立刻停，不再换方式重试', async () => {
    const site = fakeMdpi({ signedIn: false, loginResult: 'wrong' });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => mdpi.fetchAll(env), 'rejected');
    equal([site.posts.length, env.tabs.length], [1, 0]);
  });

  test('登录页原样回来（没说原因）：报登录失效，密码只交过一次', async () => {
    const site = fakeMdpi({ signedIn: false, loginResult: 'again' });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => mdpi.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length, env.data.postRefused], [1, 0, true]);
    // 下一轮：不再用同一种方式，改用标签页填表
    const next = fakeEnv(site.respond, { credential: CRED, data: env.data, tab: () => (site.signedIn = true) });
    const out = await mdpi.fetchAll(next);
    equal([out.manuscripts.length, site.posts.length, next.tabs.length, next.tabs[0].fill], [5, 1, 1, 'https://auth.mdpi.com']);
  });

  test('登录表单要把密码交到别的网站：不交', async () => {
    const site = fakeMdpi({ signedIn: false, loginPage: MDPI_LOGIN.replace('/login_check', 'https://evil.example/steal') });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => mdpi.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length, env.tabs[0].fill], [0, 1, 'https://auth.mdpi.com']);
  });

  test('没保存账号：不提交任何表单，也不白开标签页', async () => {
    const site = fakeMdpi({ signedIn: false });
    const env = fakeEnv(site.respond);
    await throws(() => mdpi.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length], [0, 0]);
  });

  // 网站的令牌四小时过期，而令牌接口照旧给会话里存着的那个；要调另一个接口才换新的
  const staleToken = (refresh) => {
    const site = fakeMdpi();
    const base = site.respond;
    site.respond = (request) => {
      if (request.url === `${S}/user/ajax/refresh_api_jwt`) return refresh(request);
      if (request.url.startsWith(`${S}/restapi/`) && request.headers['susy-auth-token'] !== 'Bearer jwt-2') return { status: 401, json: { code: 401, message: 'Expired JWT Token' } };
      return base(request);
    };
    return site;
  };

  test('登录还在、只是接口令牌过期：换一个新令牌接着读，不当成登录失效，不碰密码', async () => {
    const site = staleToken(() => ({ json: { token: 'jwt-2' } }));
    const env = fakeEnv((r) => site.respond(r), { credential: CRED });
    const out = await mdpi.fetchAll(env);
    equal(out.manuscripts.map((m) => m.id), ALL_IDS);
    const count = (part) => env.calls.filter((c) => c.url.includes(part)).length;
    // 三个列表各读一次，只有第一次被拒后重读；令牌只换一次；没去登录页，没提交表单，没开标签页
    equal([count('/restapi/'), count('refresh_api_jwt'), count('/user/login'), site.posts.length, env.tabs.length, env.logins], [4, 1, 0, 0, 0, 0]);
    equal(env.calls.find((c) => c.url.includes('refresh_api_jwt')).headers['X-Requested-With'], 'XMLHttpRequest');
    ok(env.logs.includes('接口令牌过期了，已换新的'));
  });

  test('换令牌的接口也说没登录：这才去恢复登录，恢复不了报登录失效', async () => {
    const site = staleToken(() => ({ status: 401, text: '/user/login' }));
    const env = fakeEnv((r) => site.respond(r));
    await throws(() => mdpi.fetchAll(env), 'signed-out');
    equal([env.calls.filter((c) => c.url === `${S}/user/login`).length, site.posts.length, env.tabs.length], [1, 0, 0]);
  });

  test('登录是好的，稿件接口却一直不认令牌：报改版，不让你白登录一次', async () => {
    const site = staleToken(() => ({ status: 401, text: '/user/login' }));
    // 登录页一跳就回到投稿系统（统一登录还记得你）
    const env = fakeEnv((r) => (r.url === `${S}/user/login` ? { url: D, text: DASH_HTML } : site.respond(r)));
    await throws(() => mdpi.fetchAll(env), 'changed');
  });

  test('换来的令牌还是旧的那个：不来回重试', async () => {
    const site = staleToken(() => ({ json: { token: 'jwt-1' } }));
    const env = fakeEnv((r) => (r.url === `${S}/user/login` ? { url: D, text: DASH_HTML } : site.respond(r)));
    await throws(() => mdpi.fetchAll(env), 'changed');
    const count = (part) => env.calls.filter((c) => c.url.includes(part)).length;
    equal([count('/restapi/'), count('refresh_api_jwt')], [2, 2], '每个会话读一次、换一次');
  });

  test('接口返回了不认识的内容：报改版', async () => {
    const site = fakeMdpi();
    const env = fakeEnv((r) => (r.url.includes('/restapi/') ? { json: { success: true, data: {} } } : site.respond(r)));
    await throws(() => mdpi.fetchAll(env), 'changed');
  });
});

// ---------- AIP ----------

const A = 'https://jap.peerx-press.org';
const HOME_URL = `${A}/cgi-bin/main.plex?form_type=home`;
const link = (query, text) => `<a href="cgi-bin/main.plex?${query}">${text}</a>`;
const page = (body) => `<html><head><title>Journal of Examples</title><base href="${A}/"></head><body>${link('form_type=logout&ms_id_key=K', 'Logout')}${body}</body></html>`;
const HOME = page(
  link('form_type=view_ms&j_id=1&ms_id=501&ms_rev_no=0&ms_id_key=K', 'JAP26-AR-00501') +
    link('form_type=view_ms&j_id=1&ms_id=501&ms_rev_no=1&ms_id_key=K', 'JAP26-AR-00501R1') +
    link('form_type=ndt_folder&folder_id=3&ms_id_key=K', 'Live Manuscripts (2)') +
    link('form_type=author_instructions', 'Instructions for Submitting Manuscripts') +
    link('form_type=submit_new_ms', 'Submit Manuscript'),
);
const FOLDER = page(link('form_type=view_ms&j_id=1&ms_id=502&ms_rev_no=0&ms_id_key=K', 'JAP26-AR-00502') + link('form_type=view_ms&j_id=1&ms_id=503&ms_id_key=K', 'draft'));
const detail = (fields, extra = '') => page(`<table>${Object.entries(fields).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>${extra}`);
const DETAILS = {
  501: detail({ 'Manuscript #': 'JAP26-AR-00501R1', 'Current Revision #': '1', 'Submission Date': '2026-11-03 10:20:30', 'Current Stage': 'Under Review', Title: 'Paper A', Journal: 'Journal of Examples' }),
  502: detail({ 'Manuscript #:': 'JAP26-AR-00502', 'Current Stage': 'Waiting for Revision <small>Days in Folder: 3</small>', Title: 'Paper B' }),
  503: detail({ 'Manuscript #': 'JAP26-AR-00503', 'Current Stage': 'Incomplete', Title: 'Draft' }, link('form_type=continue_halted_submission&ms_id=503', 'Continue')),
};

function fakeAip({ signedIn = true, broken = [] } = {}) {
  const site = { signedIn, posts: [], views: [] };
  site.respond = ({ url, method, form }) => {
    const query = new URL(url).searchParams;
    if (method === 'POST') {
      site.posts.push({ url, form });
      site.signedIn = true;
      return { text: HOME };
    }
    if (!site.signedIn) return { text: AIP_LOGIN };
    if (query.get('form_type') === 'home') return { text: HOME };
    if (query.get('form_type') === 'ndt_folder') return { text: FOLDER };
    if (query.get('form_type') === 'view_ms') {
      site.views.push(`${query.get('ms_id')}r${query.get('ms_rev_no') ?? ''}`);
      return { text: broken.includes(query.get('ms_id')) ? page('<p>Something else</p>') : DETAILS[query.get('ms_id')] };
    }
    return undefined;
  };
  return site;
}

suite('AIP', () => {
  const jap = aipSite('jap.peerx-press.org');

  test('网址或期刊代号 → 网站', () => {
    equal(normalizeAipHost('https://jap.peerx-press.org/cgi-bin/main.plex?form_type=home'), 'jap.peerx-press.org');
    equal(normalizeAipHost(' APL '), 'apl.peerx-press.org');
    equal(normalizeAipHost('jap.peerx-press.org.evil.example'), null);
    equal(normalizeAipHost('https://example.org'), null);
    equal(normalizeAipHost(''), null);
  });

  test('没登录的首页', () => {
    const p = aipPage(html(AIP_LOGIN), HOME_URL);
    equal([p.signedIn, p.hasLogin, p.manuscripts.length], [false, true, 0]);
  });

  test('首页：稿件取修改号最大的链接；文件夹只认稿件文件夹', () => {
    const p = aipPage(html(HOME), HOME_URL);
    equal([p.signedIn, p.hasLogin, p.journal], [true, false, 'Journal of Examples']);
    equal(p.manuscripts.map((m) => [m.msId, new URL(m.url).searchParams.get('ms_rev_no')]), [['501', '1']]);
    equal(p.folders, [`${A}/cgi-bin/main.plex?form_type=ndt_folder&folder_id=3&ms_id_key=K`]);
  });

  test('稿件页：读出状态，去掉附注，认出草稿', () => {
    const a = aipPage(html(DETAILS[502]), HOME_URL).detail;
    equal([a.ref, a.status, a.title, a.draft], ['JAP26-AR-00502', 'Waiting for Revision', 'Paper B', false]);
    equal(aipPage(html(DETAILS[503]), HOME_URL).detail.draft, true);
  });

  test('已登录：首页和文件夹里的稿件都查，草稿不算', async () => {
    const site = fakeAip();
    const env = fakeEnv(site.respond);
    const out = await jap.fetchAll(env);
    equal(out.manuscripts.map((m) => [m.id, m.ref, m.statusText, m.journal]), [
      ['aip:jap.peerx-press.org:501', 'JAP26-AR-00501R1', 'Under Review', 'Journal of Examples'],
      ['aip:jap.peerx-press.org:502', 'JAP26-AR-00502', 'Waiting for Revision', 'Journal of Examples'],
    ]);
    equal([out.complete, out.warnings.length, site.views, site.posts.length], [true, 0, ['501r1', '502r0', '503r'], 0]);
    equal(out.manuscripts[0].url, HOME_URL, '存下来的链接是首页，不带会话参数');
  });

  test('登录失效：在后台提交登录表单，不开标签页', async () => {
    const site = fakeAip({ signedIn: false });
    const env = fakeEnv(site.respond, { credential: CRED });
    const out = await jap.fetchAll(env);
    equal([out.manuscripts.length, site.posts.length, site.posts[0].url, env.tabs.length], [2, 1, `${A}/cgi-bin/main.plex`, 0]);
    const sent = Object.fromEntries(site.posts[0].form);
    equal([sent.login, sent.password, sent.submit_action, sent.form_type], ['me@example.org', 'pw-123', 'Login', 'login_results']);
  });

  test('没保存账号：报登录失效，不提交表单，也不白开标签页', async () => {
    const site = fakeAip({ signedIn: false });
    const env = fakeEnv(site.respond);
    await throws(() => jap.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length], [0, 0]);
  });

  test('登录表单要把密码交到别的网站：不在后台交，改用只认本站的标签页', async () => {
    const site = fakeAip({ signedIn: false });
    const base = site.respond;
    const env = fakeEnv((r) => {
      const reply = base(r);
      return reply.text === AIP_LOGIN ? { text: AIP_LOGIN.replace('action="https://jap.peerx-press.org/', 'action="https://evil.example/') } : reply;
    }, { credential: CRED });
    await throws(() => jap.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length, env.tabs[0].fill], [0, 1, A]);
  });

  test('一篇读不出来：其他的照常，这次算没查全', async () => {
    const site = fakeAip({ broken: ['501'] });
    const env = fakeEnv(site.respond);
    const out = await jap.fetchAll(env);
    equal([out.manuscripts.map((m) => m.ref), out.complete, out.warnings.length], [['JAP26-AR-00502'], false, 1]);
  });

  test('已经结束的稿件一天只看一次', async () => {
    const site = fakeAip();
    const old = { id: 'aip:jap.peerx-press.org:501', provider: 'aip:jap.peerx-press.org', ref: 'JAP26-AR-00501', title: 'Paper A', journal: 'J', statusText: 'Accept', stage: 'accepted', active: false };
    const env = fakeEnv(site.respond, { known: [old], data: { readAt: { 501: Date.now() - 3600000 } } });
    const out = await jap.fetchAll(env);
    equal(site.views.includes('501r1'), false);
    equal(out.manuscripts.find((m) => m.id === old.id).statusText, 'Accept');
    equal(Object.keys(env.data.readAt).sort(), ['501', '502', '503']);
  });
});

// ---------- Optica ----------
const P = 'https://prism.optica.org';
const PA = `${P}/Author`;
// 登录页照真实页面的结构写：三个表单，只有第一个有密码框
const OPTICA_LOGIN = `<html><title>Login or Create Account - Prism</title><body>
<ul><li><a href="#tabs-1">Password</a></li><li><a href="#tabs-2">Email</a></li></ul>
<div id="tabs-1"><form action="/Account/Login?ReturnUrl=%2FAuthor" method="post">
  <input name="__RequestVerificationToken" type="hidden" value="tok-1">
  <input id="UserName" name="UserName" type="text" value="">
  <input id="Password" name="Password" type="password">
  <input id="RememberMe" name="RememberMe" type="checkbox" value="true"><input name="RememberMe" type="hidden" value="false">
  <input type="submit" value="Login" name="Command"></form></div>
<div id="tabs-2"><form action="/Account/LoginByEmail" method="post"><input name="__RequestVerificationToken" type="hidden" value="tok-2"><input name="UserName" type="text"><input type="submit" value="Send Verification Email" name="Command"></form></div>
<form action="/Account/ValidateEmail" method="post"><input name="txtEmail" type="text"><input type="submit" value="Create Account" name="Command"></form>
</body></html>`;
const OPTICA_HEAD = `<thead><tr>${cell(['Start Date', 'Manuscript ID', 'Title', 'Journal', 'Process', 'Action Required'], 'th')}</tr></thead>`;
const opticaRow = (date, id, title, journal, process, action = '') =>
  `<tr>${cell([date, `<a href="/Author/ViewManuscript/${id}">${id}</a>`, `<a href="/Author/ViewManuscript/${id}">${title}</a><a href="/Author/Details/${id}"></a>`, journal, process, action])}</tr>`;
// 照真实页面的结构写：导航栏里有个 Author 链接，两张表各在一个 jQuery UI 标签页里
const OPTICA_AUTHOR = `<html><title>Queue - Prism</title><body><ul id="moduleMenu"><li><a id="authorLink" href="/Author">Author</a></li></ul><a href="/Account/LogOff">Log off</a>
<h2>My Manuscripts</h2><div id="tabs"><ul><li><a href="#tabs-1">Corresponding Author</a></li><li><a href="#tabs-2">Co-author</a></li></ul>
<div id="tabs-1"><table class="queue tablesorter">${OPTICA_HEAD}<tbody>
${opticaRow('26 Oct 2026', '600003', 'Newest paper', 'Optics Express', 'Peer Review')}
${opticaRow('06 Aug 2026', '600002', 'Paper to revise', 'Photonics Research', 'Decision Made', 'Submit Revision')}
${opticaRow('24 Nov 2024', '600001', 'Old good paper', 'Photonics Research', 'Published')}
${opticaRow('08 Sep 2023', '500001', 'Old sad paper', 'Optics Express', 'Rejected')}
</tbody></table></div>
<div id="tabs-2"><table class="queue tablesorter">${OPTICA_HEAD}<tbody>
${opticaRow('01 Feb 2026', '610009', 'Shared paper', 'Optics Letters', 'Editor Assigned')}
${opticaRow('15 Jan 2026', '590624', 'Shared sad paper', 'Optics Express', 'Manuscript Rejected')}
</tbody></table></div></div></body></html>`;

function fakeOptica({ signedIn = true, loginResult = 'ok', loginPage = OPTICA_LOGIN, author = OPTICA_AUTHOR } = {}) {
  const site = { signedIn, posts: [] };
  const login = (note = '') => ({ url: `${P}/Account/Login?ReturnUrl=%2FAuthor`, text: note + loginPage });
  site.respond = ({ url, method, form }) => {
    if (method === 'POST') {
      site.posts.push({ url, form });
      if (loginResult === 'ok') {
        site.signedIn = true;
        return { url: PA, text: author };
      }
      return login(loginResult === 'wrong' ? '<div class="validation-summary-errors">The email or password provided is incorrect.</div>' : '');
    }
    if (url === PA) return site.signedIn ? { text: author } : login();
    return undefined;
  };
  return site;
}

suite('Optica', () => {
  test('作者页：两张表都读，按表头找列，认出各自属于哪个标签页', () => {
    const page = opticaPage(html(OPTICA_AUTHOR), PA);
    equal([page.hasLogin, page.tables, page.idsInTables, page.rows.length], [false, 2, 6, 6]);
    equal(page.rows[1], { msId: '600002', title: 'Paper to revise', journal: 'Photonics Research', process: 'Decision Made', action: 'Submit Revision', started: '06 Aug 2026', url: `${P}/Author/ViewManuscript/600002`, tab: 'Corresponding Author' });
    equal([page.rows[4].msId, page.rows[4].tab], ['610009', 'Co-author']);
    equal(page.tabs, [{ label: 'Corresponding Author', href: '#tabs-1' }, { label: 'Co-author', href: '#tabs-2' }], '导航栏里的 Author 链接不算标签页');
  });

  test('登录页：认出有登录表单，没有稿件表', () => {
    const page = opticaPage(html(OPTICA_LOGIN), `${P}/Account/Login`);
    equal([page.hasLogin, page.tables, page.rows], [true, 0, []]);
    const form = loginForm(html(OPTICA_LOGIN), `${P}/Account/Login?ReturnUrl=%2FAuthor`);
    equal([form.action, form.userField, form.passField, form.submit], [`${P}/Account/Login?ReturnUrl=%2FAuthor`, 'UserName', 'Password', ['Command', 'Login']]);
    equal(fillLogin(form, CRED), [['__RequestVerificationToken', 'tok-1'], ['UserName', 'me@example.org'], ['Password', 'pw-123'], ['RememberMe', 'false'], ['Command', 'Login']]);
  });

  test('已登录：一次请求读全，拒稿和已发表的不算进行中', async () => {
    const env = fakeEnv(fakeOptica().respond);
    const out = await optica.fetchAll(env);
    equal(out.manuscripts.map((m) => m.id), ['optica:600003', 'optica:600002', 'optica:600001', 'optica:500001', 'optica:610009', 'optica:590624']);
    equal([out.complete, out.warnings, env.calls.length], [true, [], 1], '只请求作者页一次');
    const by = Object.fromEntries(out.manuscripts.map((m) => [m.ref, m]));
    const active = (ms) => ms.active ?? !['published', 'rejected', 'withdrawn'].includes(resolveStage(ms));
    equal(['600003', '600002', '600001', '500001', '610009', '590624'].map((ref) => [resolveStage(by[ref]), active(by[ref])]), [['review', true], ['revision', true], ['published', false], ['rejected', false], ['editor', true], ['rejected', false]]);
    equal([by['600002'].statusText, by['600002'].journal, by['600002'].url, by['600002'].extra], ['Decision Made · Submit Revision', 'Photonics Research', `${P}/Author/ViewManuscript/600002`, { action: 'Submit Revision' }]);
    equal([by['610009'].extra.role, new Date(by['600003'].submittedAt).getFullYear()], ['co-author', 2026]);
  });

  test('登录失效：用保存的账号在后台登录，密码只发给 Prism', async () => {
    const site = fakeOptica({ signedIn: false });
    const env = fakeEnv(site.respond, { credential: CRED });
    const out = await optica.fetchAll(env);
    equal([out.manuscripts.length, site.posts.length, site.posts[0].url, env.tabs.length], [6, 1, `${P}/Account/Login?ReturnUrl=%2FAuthor`, 0]);
    equal(Object.fromEntries(site.posts[0].form).Password, 'pw-123');
  });

  test('网站说密码不对：立刻停', async () => {
    const site = fakeOptica({ signedIn: false, loginResult: 'wrong' });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => optica.fetchAll(env), 'rejected');
    equal([site.posts.length, env.tabs.length], [1, 0]);
  });

  test('登录页原样回来：报登录失效，密码只交过一次，下一轮换标签页填表', async () => {
    const site = fakeOptica({ signedIn: false, loginResult: 'again' });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => optica.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length, env.data.postRefused], [1, 0, true]);
    const next = fakeEnv(site.respond, { credential: CRED, data: env.data, tab: () => (site.signedIn = true) });
    const out = await optica.fetchAll(next);
    equal([out.manuscripts.length, site.posts.length, next.tabs.length, next.tabs[0].fill], [6, 1, 1, P]);
    equal([next.tabs[0].done(`${P}/Author`), next.tabs[0].done(`${P}/Account/Login?ReturnUrl=%2FAuthor`), next.tabs[0].done('https://prism.optica.org.evil.example/Author')], [true, false, false]);
  });

  test('登录表单要把密码交到别的网站：不交', async () => {
    const site = fakeOptica({ signedIn: false, loginPage: OPTICA_LOGIN.replace('/Account/Login?ReturnUrl=%2FAuthor', 'https://evil.example/steal') });
    const env = fakeEnv(site.respond, { credential: CRED });
    await throws(() => optica.fetchAll(env), 'signed-out');
    equal(site.posts.length, 0);
  });

  test('没保存账号：不提交任何表单，也不白开标签页', async () => {
    const site = fakeOptica({ signedIn: false });
    const env = fakeEnv(site.respond);
    await throws(() => optica.fetchAll(env), 'signed-out');
    equal([site.posts.length, env.tabs.length], [0, 0]);
  });

  test('登录着但页面上没有稿件表：不报登录失效，提醒没认出', async () => {
    const env = fakeEnv(fakeOptica({ author: '<html><body><h2>My Manuscripts</h2><p>redesigned</p></body></html>' }).respond);
    const out = await optica.fetchAll(env);
    equal([out.manuscripts, out.complete, out.warnings.length], [[], false, 1]);
  });
});

// ---------- Elsevier ----------

const E_API = 'https://tnlkuelk67.execute-api.us-east-1.amazonaws.com/tracker/';
const U1 = '0a1b2c3d-1111-4aaa-8bbb-000000000001';
const U2 = '0a1b2c3d-2222-4aaa-8bbb-000000000002';
// 字段和取值的样子照真实回答写：日期是秒，审稿人数是字符串，邀请数会带加号
const tracked = (over = {}) => ({
  PubdNumber: 'DEMO-D-26-00001',
  ManuscriptTitle: 'A paper about <i>examples</i> &amp; tests',
  JournalName: 'Journal of Demonstrations',
  JournalAcronym: 'DEMO',
  CorrespondingAuthor: 'A. Author',
  FirstAuthor: 'A. Author',
  Status: 3,
  SubmissionDate: 1791504000,
  LastUpdated: 1796774400,
  LatestRevisionNumber: 0,
  DocumentId: 12345,
  ReviewSummary: { ReviewInvitationsSent: '2+', ReviewInvitationsAccepted: '2', ReviewsCompleted: '0' },
  ...over,
});
/** answers：编号 → 回答（对象是稿件；数字是 HTTP 状态；'down' 是连不上）。 */
const fakeTracker = (answers) => ({ url }) => {
  const answer = answers[url.slice(E_API.length)];
  if (answer === 'down') throw network('连不上追踪接口');
  if (typeof answer === 'number') return { status: answer, text: '' };
  return answer ? { json: answer } : { status: 404, text: '' };
};

suite('Elsevier', () => {
  test('追踪链接：从链接或单独的编号里认出来，认不出的不收', () => {
    equal(trackId(`https://track.authorhub.elsevier.com/?uuid=${U1}`), U1);
    equal(trackId(`  ${U1.toUpperCase()}  `), U1);
    equal([trackId('https://track.authorhub.elsevier.com/'), trackId('DEMO-D-26-00001'), trackId(''), trackId(null)], [null, null, null, null]);
    equal(elsevier([U1, `x?uuid=${U1}`, 'junk', U2]).tracks, [U1, U2], '重复的只算一条');
  });

  test('审稿中：稿件号、期刊、日期、审稿人数都读出来，不带 Cookie', async () => {
    const env = fakeEnv(fakeTracker({ [U1]: tracked() }));
    const out = await elsevier([U1]).fetchAll(env);
    equal([out.complete, out.warnings, env.calls.length, env.calls[0].url, env.calls[0].anonymous], [true, [], 1, E_API + U1, true]);
    const [ms] = out.manuscripts;
    equal([ms.id, ms.ref, ms.journal, ms.title], ['elsevier:DEMO-D-26-00001', 'DEMO-D-26-00001', 'Journal of Demonstrations', 'A paper about examples & tests']);
    equal([ms.statusText, resolveStage(ms), ms.active], ['Under Review（审稿人已接受 2，已审回 0）', 'review', undefined]);
    equal([ms.submittedAt, ms.updatedAt, ms.url], [1791504000000, 1796774400000, `https://track.authorhub.elsevier.com/?uuid=${U1}`]);
    equal(ms.extra, { code: 3, invited: '2+', em: 'https://www.editorialmanager.com/demo/' });
    equal(env.data.refs, { [U1]: 'elsevier:DEMO-D-26-00001' });
    ok(!env.logs.join(' ').includes(U1), '完整的编号不进日志');
  });

  test('状态号：3 和 23 是审稿中，4 和别的都算待决定；修改稿记下第几轮', async () => {
    const one = async (over) => (await elsevier([U1]).fetchAll(fakeEnv(fakeTracker({ [U1]: tracked(over) })))).manuscripts[0];
    equal([resolveStage(await one({ Status: 23 })), resolveStage(await one({ Status: 4 })), resolveStage(await one({ Status: 9 }))], ['review', 'decision', 'decision']);
    equal((await one({ Status: 4, ReviewSummary: { ReviewInvitationsSent: '3', ReviewInvitationsAccepted: '2', ReviewsCompleted: '2' } })).statusText, 'Required Reviews Complete（审稿人已接受 2，已审回 2）');
    equal([(await one({ Status: 9, ReviewSummary: undefined })).statusText, (await one({ LatestRevisionNumber: 2 })).extra.revision], ['Review Complete', 2]);
  });

  test('有人交了审稿意见：状态文字变了，会当成一次变化', async () => {
    const before = (await elsevier([U1]).fetchAll(fakeEnv(fakeTracker({ [U1]: tracked() })))).manuscripts;
    const first = merge({}, 'elsevier', before, { now: 1000, first: true });
    const after = (await elsevier([U1]).fetchAll(fakeEnv(fakeTracker({ [U1]: tracked({ ReviewSummary: { ReviewInvitationsSent: '2+', ReviewInvitationsAccepted: '2', ReviewsCompleted: '1' } }) })))).manuscripts;
    const { changes } = merge(first.next, 'elsevier', after, { now: 2000 });
    equal(changes.map((c) => [c.kind, c.ms.statusText, c.from]), [['status', 'Under Review（审稿人已接受 2，已审回 1）', 'Under Review（审稿人已接受 2，已审回 0）']]);
  });

  test('追踪页查不到了：第一次先不动，连着两次才提醒去 Editorial Manager 看结果', async () => {
    const provider = elsevier([U1]);
    const env1 = fakeEnv(fakeTracker({ [U1]: tracked() }));
    const known = merge({}, 'elsevier', (await provider.fetchAll(env1)).manuscripts, { now: 1000, first: true }).next;
    const env2 = fakeEnv(fakeTracker({}), { known: Object.values(known), data: env1.data });
    const once = await provider.fetchAll(env2);
    equal([once.manuscripts[0].statusText, once.complete, once.warnings, env2.data.misses], ['Under Review（审稿人已接受 2，已审回 0）', true, [], { [U1]: 1 }]);
    const env3 = fakeEnv(fakeTracker({}), { known: Object.values(known), data: env2.data });
    const twice = (await provider.fetchAll(env3)).manuscripts[0];
    equal([twice.statusText, resolveStage(twice), twice.active, twice.url, twice.extra.ended], ['审稿阶段可能已结束（追踪页已查不到）', 'decision', true, 'https://www.editorialmanager.com/demo/', true]);
    const { next, changes } = merge(known, 'elsevier', [twice], { now: 3000 });
    equal([changes.length, changes[0].kind, next['elsevier:DEMO-D-26-00001'].active], [1, 'status', true]);
    // 之后每次还是查不到：状态不再变，不重复提醒
    const env4 = fakeEnv(fakeTracker({}), { known: Object.values(next), data: env3.data });
    equal(merge(next, 'elsevier', (await provider.fetchAll(env4)).manuscripts, { now: 4000 }).changes, []);
    // 又查到了（接口恢复）：回到真实状态，不算数的那两次清掉
    const env5 = fakeEnv(fakeTracker({ [U1]: tracked() }), { known: Object.values(next), data: env4.data });
    equal([(await provider.fetchAll(env5)).manuscripts[0].statusText, env5.data.misses], ['Under Review（审稿人已接受 2，已审回 0）', {}]);
  });

  test('从来没查到过的链接：只提醒，不编出稿件', async () => {
    const env = fakeEnv(fakeTracker({ [U1]: tracked() }));
    const out = await elsevier([U1, U2]).fetchAll(env);
    equal([out.manuscripts.length, out.complete, out.warnings.length, out.warnings[0].includes('0a1b2c3d…'), out.warnings[0].includes(U2)], [1, true, 1, true, false]);
  });

  test('有一条连不上：别的照查，这次不算查全；全都连不上才算网络问题', async () => {
    const env = fakeEnv(fakeTracker({ [U1]: 'down', [U2]: tracked({ PubdNumber: 'DEMO-D-26-00002' }) }));
    const out = await elsevier([U1, U2]).fetchAll(env);
    equal([out.manuscripts.map((m) => m.ref), out.complete, out.warnings.length], [['DEMO-D-26-00002'], false, 1]);
    await throws(() => elsevier([U1, U2]).fetchAll(fakeEnv(fakeTracker({ [U1]: 'down', [U2]: 'down' }))), 'network');
  });

  test('接口变样了：不当成稿件没了', async () => {
    const known = [{ id: 'elsevier:DEMO-D-26-00001', statusText: 'Under Review', stage: 'review', active: true }];
    const data = () => ({ refs: { [U1]: 'elsevier:DEMO-D-26-00001' } });
    await throws(() => elsevier([U1]).fetchAll(fakeEnv(fakeTracker({ [U1]: { message: 'moved' } }), { known, data: data() })), 'changed');
    await throws(() => elsevier([U1]).fetchAll(fakeEnv(fakeTracker({ [U1]: 403 }), { known, data: data() })), 'changed');
  });

  test('两条链接指向同一篇：只记一篇，查得到的那条算数', async () => {
    const provider = elsevier([U1, U2]);
    const known = [{ id: 'elsevier:DEMO-D-26-00001', statusText: 'Under Review', stage: 'review', active: true, extra: { ended: true } }];
    const env = fakeEnv(fakeTracker({ [U2]: tracked({ LatestRevisionNumber: 1 }) }), { known, data: { refs: { [U1]: 'elsevier:DEMO-D-26-00001' } } });
    const out = await provider.fetchAll(env);
    equal([out.manuscripts.length, out.manuscripts[0].extra.revision, out.manuscripts[0].extra.ended], [1, 1, undefined]);
  });

  test('一条链接都没加：不发请求', async () => {
    const env = fakeEnv(() => null);
    equal([await elsevier([]).fetchAll(env), env.calls.length, env.logs], [{ manuscripts: [], complete: true, warnings: [] }, 0, []]);
    equal(elsevier(undefined).tracks, []);
  });
});

// ---------- SciCloud ----------

const SC = 'https://www.scicloudcenter.com';
const SC_LIST = `${SC}/LPE/author/coAuthored`;
const SC_LOGIN = `<html><title>SciCloud</title><body>
<form id="loginForm" class="accountLogin" action="/LPE/webAuth" method="post">
  <input type="text" class="form-control" name="name" value="" placeholder="Please input account">
  <input type="password" class="form-control" name="password" value="" autocomplete="off">
  <input type="hidden" name="locale" value="en">
</form>
<form method="post" action="/LPE/webAuth" class="smsLogin" id="smsLoginForm" style="display:none;">
  <input type="text" name="name" value=""><input type="text" name="imgCode" value=""><input type="text" name="password" value="">
  <input type="hidden" name="locale" value="en"><input type="hidden" name="authType" value="sms_login">
</form></body></html>`;
// 照真实页面的结构写：左边菜单带篇数，状态一格两行，标题一格里还有别的链接，表尾是页码
const scRow = (ref, title, status, submitted, handler = 'ED: <span>Not Assigned</span>') => `<tr>
  <td><div><p>${handler} </p><br><p style="word-break: keep-all"><i class="icon icon-circle"></i> ${status} </p></div></td>
  <td><p><a href="javascript:void(0);" onclick="viewSubmissionContent('tok', '0', '0');">${ref}</a></p></td>
  <td><p><a href="javascript:void(0);" onclick="viewSubmissionContent('tok', '0', '0');">${title}</a></p><p><a href="javascript:void(0);">View Submission</a></p><p>Submitter : Someone Else</p><p><a href="javascript:void(0);">Cover Letter</a></p></td>
  <td>2026-12-01</td><td>${submitted}</td></tr>`;
const scPage = (rows, menu = '') => `<html><title>SciCloud</title><body><a href="/LPE/logout">Log Out</a>
<ul class="nav nav-primary nav-stacked left-menu">
  <li><a href="/LPE/author/newSubmission">Start New Submission</a></li>${menu}
  <li><a href="/LPE/author/coAuthored"><span class="label label-badge label-primary">${rows.length}</span> Co-authored Manuscripts</a></li>
  <li><a href="/LPE/author/acmUnProofPage"><span class="label label-badge">0</span> UnProof Articles</a></li>
  <li><a href="/LPE/author/orderList">My Bills</a></li><li><a href="/LPE/author/recentEmail">20 Most Recent E-mails</a></li>
</ul>
<table class="table table-bordered table-word-keep"><thead><tr><th>Status</th><th>Manuscript ID</th><th>Manuscript Title</th><th>Created</th><th>Submitted</th></tr></thead>
<tbody>${rows.join('')}<tr><td colspan="5">1-${rows.length}</td></tr></tbody></table></body></html>`;
const SC_CO = scPage([scRow('LPE-2026-0030', 'A shared paper', 'Awaiting Editorial Assistants Assign ED', '2026-12-13')]);

function fakeScicloud({ signedIn = true, loginResult = 'ok', pages = { [SC_LIST]: SC_CO } } = {}) {
  const site = { signedIn, posts: [] };
  site.respond = ({ url, method, form }) => {
    if (method === 'POST' && url === `${SC}/LPE/webAuth`) {
      site.posts.push({ url, form });
      if (loginResult === 'ok') site.signedIn = true;
      return site.signedIn ? { url: `${SC}/LPE/mainPage/index`, text: '<html><body><a href="/LPE/logout">Log Out</a></body></html>' } : { url: `${SC}/LPE/login/index`, text: loginResult === 'wrong' ? SC_LOGIN.replace('<form id', '<p>Account or password is incorrect</p><form id') : SC_LOGIN };
    }
    if (!site.signedIn) return { url: `${SC}/LPE/login/index`, text: SC_LOGIN };
    return pages[url] ? { text: pages[url] } : undefined;
  };
  return site;
}

suite('SciCloud', () => {
  const lpe = scicloudSite('LPE');

  test('网址 → 期刊代号；不是 SciCloud 的不认', () => {
    equal([normalizeScicloudCode(SC_LIST), normalizeScicloudCode('www.scicloudcenter.com/LPE'), normalizeScicloudCode('scicloudcenter.com/NSR/login/index')], ['LPE', 'LPE', 'NSR']);
    equal([normalizeScicloudCode('https://www.scicloudcenter.com/'), normalizeScicloudCode('jap.peerx-press.org'), normalizeScicloudCode('https://scicloudcenter.com.evil.example/LPE'), normalizeScicloudCode('LPE'), normalizeScicloudCode('')], [null, null, null, null, null]);
    equal([lpe.id, lpe.name, lpe.host, lpe.credentialIds, lpe.listed], ['scicloud:LPE', 'SciCloud · LPE', 'scicloudcenter.com/LPE', ['scicloud:LPE'], { key: 'scicloudSites', value: 'LPE' }]);
    equal([lpe.userPages.test(SC_LIST), lpe.userPages.test(`${SC}/LPE/login/index`), lpe.userPages.test(`${SC}/NSR/author/coAuthored`)], [true, false, false]);
  });

  test('稿件页：按表头找列，状态和处理人分开，页码那一行不算，菜单里的队列和篇数读出来', () => {
    const page = scicloudPage(html(SC_CO), SC_LIST);
    equal([page.signedIn, page.hasLogin, page.tables, page.rows.length], [true, false, 1, 1]);
    equal(page.rows[0], { ref: 'LPE-2026-0030', title: 'A shared paper', status: 'Awaiting Editorial Assistants Assign ED', handler: 'ED: Not Assigned', created: '2026-12-01', submitted: '2026-12-13', hasSubmitted: true });
    equal(page.queues.map((q) => [q.label, q.count, q.url.slice(SC.length)]), [['Start New Submission', null, '/LPE/author/newSubmission'], ['Co-authored Manuscripts', 1, '/LPE/author/coAuthored'], ['UnProof Articles', 0, '/LPE/author/acmUnProofPage'], ['My Bills', null, '/LPE/author/orderList'], ['Most Recent E-mails', null, '/LPE/author/recentEmail']]);
    const login = scicloudPage(html(SC_LOGIN), `${SC}/LPE/login/index`);
    equal([login.signedIn, login.hasLogin, login.rows], [false, true, []]);
  });

  test('已登录：共同作者的稿件读出来，只请求一次，不去碰「新投稿」', async () => {
    const env = fakeEnv(fakeScicloud().respond);
    const out = await lpe.fetchAll(env);
    equal([out.complete, out.warnings, env.calls.map((c) => c.url)], [true, [], [SC_LIST]]);
    const [ms] = out.manuscripts;
    equal([ms.id, ms.ref, ms.journal, ms.title, ms.statusText, resolveStage(ms), ms.url, ms.extra], ['scicloud:LPE:LPE-2026-0030', 'LPE-2026-0030', 'LPE', 'A shared paper', 'Awaiting Editorial Assistants Assign ED', 'editor', SC_LIST, { role: 'co-author', handler: 'ED: Not Assigned' }]);
    equal(new Date(ms.submittedAt).getMonth(), 11);
  });

  test('菜单里别的队列有稿件：也读；同一篇两边都有时算自己的；草稿不算', async () => {
    const mine = `${SC}/LPE/author/submitted`;
    const menu = '<li><a href="/LPE/author/submitted"><span class="label label-badge">2</span> Submitted Manuscripts</a></li>';
    const pages = {
      [SC_LIST]: scPage([scRow('LPE-2026-0030', 'A shared paper', 'Awaiting Editorial Assistants Assign ED', '2026-12-13'), scRow('LPE-2026-0040', 'My paper', 'Under Review', '2026-12-02')], menu),
      [mine]: scPage([scRow('LPE-2026-0040', 'My paper', 'Under Review', '2026-12-02', 'ED: <span>Dr. Editor</span>'), scRow('LPE-2026-0041', 'A draft', 'Draft', '')], menu),
    };
    const env = fakeEnv(fakeScicloud({ pages }).respond);
    const out = await lpe.fetchAll(env);
    equal(out.manuscripts.map((m) => [m.ref, m.extra.role, resolveStage(m), m.url.slice(SC.length)]), [['LPE-2026-0040', undefined, 'review', '/LPE/author/submitted'], ['LPE-2026-0030', 'co-author', 'editor', '/LPE/author/coAuthored']]);
    equal(env.calls.map((c) => c.url), [SC_LIST, mine]);
  });

  test('登录失效：用保存的账号在后台登录，密码只发给这本期刊的登录地址', async () => {
    const site = fakeScicloud({ signedIn: false });
    const env = fakeEnv(site.respond, { credential: CRED });
    const out = await lpe.fetchAll(env);
    equal([out.manuscripts.length, site.posts.length, site.posts[0].url, env.tabs.length], [1, 1, `${SC}/LPE/webAuth`, 0]);
    equal(site.posts[0].form, [['name', 'me@example.org'], ['password', 'pw-123'], ['locale', 'en']]);
  });

  test('密码不对：立刻停；登录页原样回来：下一轮换标签页；没账号：什么都不交', async () => {
    const wrong = fakeScicloud({ signedIn: false, loginResult: 'wrong' });
    await throws(() => lpe.fetchAll(fakeEnv(wrong.respond, { credential: CRED })), 'rejected');
    const again = fakeScicloud({ signedIn: false, loginResult: 'again' });
    const env = fakeEnv(again.respond, { credential: CRED });
    await throws(() => lpe.fetchAll(env), 'signed-out');
    equal([again.posts.length, env.tabs.length, env.data.postRefused], [1, 0, true]);
    const next = fakeEnv(again.respond, { credential: CRED, data: env.data, tab: () => (again.signedIn = true) });
    equal([(await lpe.fetchAll(next)).manuscripts.length, again.posts.length, next.tabs[0].fill, next.tabs[0].done(SC_LIST), next.tabs[0].done(`${SC}/LPE/login/index`)], [1, 1, SC, true, false]);
    const none = fakeScicloud({ signedIn: false });
    const bare = fakeEnv(none.respond);
    await throws(() => lpe.fetchAll(bare), 'signed-out');
    equal([none.posts.length, bare.tabs.length], [0, 0]);
  });

  test('登录表单要把密码交到别的期刊或别的网站：不交', async () => {
    for (const action of ['https://evil.example/steal', '/OTHER/webAuth']) {
      const site = fakeScicloud({ signedIn: false });
      const respond = (request) => {
        const reply = site.respond(request);
        return reply?.text === SC_LOGIN ? { ...reply, text: SC_LOGIN.replace('action="/LPE/webAuth"', `action="${action}"`) } : reply;
      };
      await throws(() => lpe.fetchAll(fakeEnv(respond, { credential: CRED })), 'signed-out');
      equal(site.posts.length, 0);
    }
  });

  test('菜单上标着有稿件、页面上却没有表：提醒没认出，不当成没有稿件', async () => {
    const env = fakeEnv(fakeScicloud({ pages: { [SC_LIST]: SC_CO.replace(/<table[\s\S]*<\/table>/, '<p>redesigned</p>') } }).respond);
    const out = await lpe.fetchAll(env);
    equal([out.manuscripts, out.complete, out.warnings.length], [[], false, 1]);
  });
});

// ---------- IEEE ----------

const I_ORIGIN = 'https://publishingportal.ieee.org';
const I_DASH = `${I_ORIGIN}/app/dashboard`;
const I_API = 'https://api-platform-prod.chronoshub.io/integration/s1/manuscriptSummary';
// 字段名来自门户自己的页面脚本，数值是编的
const iJwt = (exp) => `aaa.${btoa(JSON.stringify({ exp })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.sig`;
const I_TOKEN = iJwt(Math.floor(Date.now() / 1000) + 3600);
const iPage = (user = 'user-0001') => `<!doctype html><html><body><div id="app"\r\n      data-customer="IEEE"\r\n      data-session="s1"\r\n      data-user="${user}"\r\n      data-profile-type="Publisher"></div></body></html>`;
const iItem = (no, status, over = {}) => ({ documentId: `doc-${no}`, documentNo: no, manuscriptTitle: `Paper ${no}`, journalName: 'IEEE Transactions on Examples', journalShortName: 'tex', status, subStatus: status, createdDate: '2026-11-01T08:00:00Z', submittedDate: '2026-11-03T08:00:00Z', ...over });
const iEnv = (list, { token = I_TOKEN, page = { text: iPage() }, api } = {}) =>
  fakeEnv((request) => (request.url === I_DASH ? page : request.url.startsWith(I_API) ? api || { json: list } : null), { cookies: { [`${I_ORIGIN}/|platform_token`]: token } });

suite('IEEE', () => {
  test('接口里的一条 → 稿件；拒稿但允许重投的归到「需修改」；草稿不算', () => {
    const ms = summaryToManuscript(iItem('TEX-2026-11-0123', 'Under Review', { decisionDate: '2026-12-01T08:00:00Z', dueDate: '2026-12-20T08:00:00Z' }));
    equal([ms.id, ms.ref, ms.journal, ms.title, ms.statusText, resolveStage(ms), ms.url], ['ieee:doc-TEX-2026-11-0123', 'TEX-2026-11-0123', 'IEEE Transactions on Examples', 'Paper TEX-2026-11-0123', 'Under Review', 'review', I_DASH]);
    equal([ms.submittedAt, ms.updatedAt, ms.extra.decidedAt, ms.extra.dueAt].map((t) => new Date(t).toISOString()), ['2026-11-03T08:00:00.000Z', '2026-12-01T08:00:00.000Z', '2026-12-01T08:00:00.000Z', '2026-12-20T08:00:00.000Z']);
    const offered = summaryToManuscript(iItem('R-1', 'Rejected', { subStatus: 'Rejected with Resubmit' }));
    equal([offered.statusText, resolveStage(offered)], ['Resubmission Offered', 'revision']);
    equal(['Rejected', 'Accepted', 'Accepted (Final Files)', 'In Revision', 'Withdrawn'].map((status) => resolveStage(summaryToManuscript(iItem('R-2', status)))), ['rejected', 'accepted', 'accepted', 'revision', 'withdrawn']);
    equal(resolveStage(summaryToManuscript(iItem('R-3', 'Processing', { subStatus: 'Submission Postprocessing' }))), 'submitted');
    equal([summaryToManuscript(iItem('D-1', 'Draft')), summaryToManuscript(iItem('', 'chronosHubSubmitted', { submittedDate: null })), summaryToManuscript({}), summaryToManuscript(null)], [null, null, null, null]);
  });

  test('日期：标准写法；斜杠写法里第一个数大于 12 的是日', () => {
    const at = (value) => {
      const d = new Date(summaryToManuscript(iItem('R-1', 'Under Review', { submittedDate: value })).submittedAt);
      return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
    };
    equal([at('25/12/2026 10:30:00'), at('12/25/2026 10:30:00'), at('03/11/2026')], [[2026, 12, 25, 10, 30], [2026, 12, 25, 10, 30], [2026, 3, 11, 0, 0]]);
    equal(summaryToManuscript(iItem('R-1', 'Under Review', { submittedDate: 'soon' })).submittedAt, undefined);
  });

  test('已登录：从网页拿用户编号，把页面存在 Cookie 里的令牌放进请求头，一次读全', async () => {
    const env = iEnv([iItem('TEX-2026-11-0123', 'Under Review'), iItem('TEX-2026-11-0123', 'Under Review'), iItem('TEX-2025-01-0005', 'Rejected'), iItem('D-1', 'Draft')]);
    const out = await ieee.fetchAll(env);
    equal([out.manuscripts.map((m) => m.ref), out.complete, out.warnings, env.cookiesRead], [['TEX-2026-11-0123', 'TEX-2025-01-0005'], true, [], [`${I_ORIGIN}/|platform_token`]]);
    const [page, api] = env.calls;
    const asked = new URL(api.url);
    equal([env.calls.length, page.url, page.anonymous, asked.origin + asked.pathname, Object.fromEntries(asked.searchParams), api.headers.Authorization, api.anonymous], [2, I_DASH, false, I_API, { userId: 'user-0001', s1Profile: 'ieee', profileId: 'ieee' }, `Bearer ${I_TOKEN}`, true]);
    equal(JSON.stringify([env.data, env.logs]).includes(I_TOKEN), false, '令牌不留下来，也不写进记录');
    equal(env.logs.some((line) => /登录凭证还能用 (59|60) 分钟/.test(line)), true);
    equal((await ieee.fetchAll(iEnv([]))).manuscripts, []);
    equal((await ieee.fetchAll(iEnv(null, { api: { text: '' } }))).manuscripts, [], '一篇也没有时接口可能什么都不回');
  });

  test('登录凭证过期：开后台标签页让门户续上，只在 IEEE 统一登录页上填账号；续上了接着查', async () => {
    const cookies = { [`${I_ORIGIN}/|platform_token`]: iJwt(Math.floor(Date.now() / 1000) - 60) };
    const env = fakeEnv((request) => (request.url === I_DASH ? { text: iPage() } : request.url.startsWith(I_API) ? { json: [iItem('TEX-2026-11-0123', 'Under Review')] } : null), {
      cookies,
      tab: async (request) => {
        equal([request.url, request.fill, request.done, await request.probe()], [`${I_ORIGIN}/app/login`, 'https://services10.ieee.org', undefined, false]);
        equal([ieee.signIn, ieee.home], [`${I_ORIGIN}/app/login`, I_DASH], '「打开登录页」也去登录入口，不是去仪表盘');
        cookies[`${I_ORIGIN}/|platform_token`] = I_TOKEN; // 门户的页面在标签页里把令牌续上了
        return request.probe();
      },
    });
    const out = await ieee.fetchAll(env);
    equal([out.manuscripts.map((m) => m.ref), env.tabs.length, env.data.tabAt, env.calls.at(-1).headers.Authorization], [['TEX-2026-11-0123'], 1, 0, `Bearer ${I_TOKEN}`]);
  });

  test('没登录、令牌没有或过期，标签页也续不上：提醒登录，不向后台发请求；没保存账号时标签页一天只开一次', async () => {
    for (const page of [{ url: `${I_ORIGIN}/app/login`, text: iPage('') }, { text: iPage('') }, { status: 401, text: '' }]) {
      const env = iEnv([], { page });
      await throws(() => ieee.fetchAll(env), 'signed-out');
      equal([env.calls.every((c) => c.url === I_DASH), env.cookiesRead.length, env.tabs.length, env.data.tabAt > 0], [true, 0, 1, true]);
      await throws(() => ieee.fetchAll(env), 'signed-out');
      equal(env.tabs.length, 1, '一天之内不再开');
      env.data.tabAt = Date.now() - 25 * 3600000;
      await throws(() => ieee.fetchAll(env), 'signed-out');
      equal(env.tabs.length, 2);
    }
    for (const token of [null, '', 'not a token', '%E0%A4%A', iJwt(Math.floor(Date.now() / 1000) - 60)]) {
      const env = iEnv([], { token });
      await throws(() => ieee.fetchAll(env), 'signed-out');
      equal([env.calls.every((c) => c.url === I_DASH), env.tabs.length], [true, 1]);
    }
    // 保存了账号：每次都试，账号用过一回就不再填（runner 管着）
    const saved = fakeEnv((request) => (request.url === I_DASH ? { text: iPage('') } : null), { credential: { username: 'a@example.org', password: 'pw' } });
    await throws(() => ieee.fetchAll(saved), 'signed-out');
    await throws(() => ieee.fetchAll(saved), 'signed-out');
    equal(saved.tabs.length, 2);
    const refused = iEnv([], { api: { status: 401, text: '' } });
    await throws(() => ieee.fetchAll(refused), 'signed-out');
    equal([refused.calls.length, refused.tabs.length], [2, 0]);
  });

  test('网页或回答变样：算改版，不当成没有稿件', async () => {
    await throws(() => ieee.fetchAll(iEnv([], { page: { text: '<!doctype html><html><body><div id="root"></div></body></html>' } })), 'changed');
    await throws(() => ieee.fetchAll(iEnv([], { page: { status: 500, text: 'oops' } })), 'changed');
    await throws(() => ieee.fetchAll(iEnv(null, { api: { json: { manuscripts: [] } } })), 'changed');
    await throws(() => ieee.fetchAll(iEnv(null, { api: { status: 500, text: 'oops' } })), 'changed');
  });
});

// ---------- Springer Nature ----------

const N = 'https://submission.springernature.com';
const N_LIST = `${N}/your-submissions`;
const N_ID = '0a1b2c3d-aaaa-4bbb-8ccc-000000000001';
const N_ID2 = '0a1b2c3d-aaaa-4bbb-8ccc-000000000002';
const N_LOGIN = { url: 'https://idp-personal-authenticator.springernature.com/gateway', text: '<html><body><form><input type="email" name="email"></form></body></html>' };
// 结构来自公开资料：没有用真实账号看过
const nList = (ids) => `<html><body><h1>Your submissions</h1><ul class="c-submissions-list">${ids.map((id) => `<li><a href="/submission-details/${id}">View details</a></li>`).join('')}</ul><a href="/your-submissions">Your submissions</a></body></html>`;
const N_EMPTY = '<html><body><h1>Your submissions</h1><div class="c-submissions-list"><p>No records found</p></div></body></html>';
const nDetail = (status, title = 'A paper for Nature Examples') => `<html><body><main>
<section><h2>Current status</h2><h3>${status}</h3><p>Last update: 01 December 2026</p></section>
<section><h2>Progress so far</h2><ol><li><span>Submission received</span></li><li aria-current="step"><span>Peer review</span></li></ol></section>
<section><h2>Your submission</h2><dl><dt>Title</dt><dd>${title}</dd><dt>Type</dt><dd>Article</dd><dt>Journal</dt><dd>Nature Examples</dd></dl></section>
<section><h2>Need help?</h2><p>Contact us</p></section></main></body></html>`;

suite('Springer Nature', () => {
  test('列表页：找出每篇稿件的页面；空列表和登录页各认各的', () => {
    const list = springerPage(html(nList([N_ID, N_ID2, N_ID])), N_LIST);
    equal([list.login, list.empty, list.detail, list.details], [false, false, null, [{ id: N_ID, url: `${N}/submission-details/${N_ID}` }, { id: N_ID2, url: `${N}/submission-details/${N_ID2}` }]]);
    const empty = springerPage(html(N_EMPTY), N_LIST);
    equal([empty.empty, empty.details], [true, []]);
    equal(springerPage(html(N_LOGIN.text), N_LOGIN.url).login, true);
  });

  test('稿件页：状态、当前步骤、标题、期刊、更新日期，各在各的小节里找', () => {
    const { detail } = springerPage(html(nDetail('Reviewers are assessing your submission')), `${N}/submission-details/${N_ID}`);
    equal(detail, { status: 'Reviewers are assessing your submission', step: 'Peer review', title: 'A paper for Nature Examples', type: 'Article', journal: 'Nature Examples', updated: '01 December 2026' });
    const bare = springerPage(html('<html><body><h1>Something else</h1></body></html>'), `${N}/submission-details/${N_ID}`).detail;
    equal([bare.status, bare.title, bare.step], ['', '', '']);
  });

  test('已登录：逐篇读，状态归类', async () => {
    const pages = { [N_LIST]: nList([N_ID, N_ID2]), [`${N}/submission-details/${N_ID}`]: nDetail('Reviewers are assessing your submission'), [`${N}/submission-details/${N_ID2}`]: nDetail('Your submission has been rejected', 'Second paper') };
    const env = fakeEnv(({ url }) => (pages[url] ? { text: pages[url] } : undefined));
    const out = await springer.fetchAll(env);
    equal([out.complete, out.warnings, env.calls.length, env.tabs.length], [true, [], 3, 0]);
    equal(out.manuscripts.map((m) => [m.id, m.journal, m.title, m.statusText, resolveStage(m), m.extra.step]), [[`springer:${N_ID}`, 'Nature Examples', 'A paper for Nature Examples', 'Reviewers are assessing your submission', 'review', 'Peer review'], [`springer:${N_ID2}`, 'Nature Examples', 'Second paper', 'Your submission has been rejected', 'rejected', 'Peer review']]);
    equal(new Date(out.manuscripts[0].updatedAt).getMonth(), 11);
  });

  test('空列表是 0 篇；认不出的列表算改版，不当成 0 篇；稿件页都读不出状态也算改版', async () => {
    equal((await springer.fetchAll(fakeEnv(() => ({ text: N_EMPTY })))).manuscripts, []);
    await throws(() => springer.fetchAll(fakeEnv(() => ({ text: '<html><body><h1>Your submissions</h1><div id="app"></div></body></html>' }))), 'changed');
    const pages = { [N_LIST]: nList([N_ID]), [`${N}/submission-details/${N_ID}`]: '<html><body><h1>New design</h1></body></html>' };
    await throws(() => springer.fetchAll(fakeEnv(({ url }) => ({ text: pages[url] }))), 'changed');
  });

  test('登录失效：开后台标签页试着续一次，不填账号；续不上就提醒，一天内不再开', async () => {
    const site = { signedIn: false };
    const respond = ({ url }) => (!site.signedIn ? N_LOGIN : url === N_LIST ? { text: N_EMPTY } : undefined);
    const env = fakeEnv(respond, { tab: () => false });
    await throws(() => springer.fetchAll(env), 'signed-out');
    equal([env.tabs.length, env.tabs[0].url, env.tabs[0].fill, env.tabs[0].done(N_LIST), env.tabs[0].done(N_LOGIN.url)], [1, N_LIST, undefined, true, false]);
    const later = fakeEnv(respond, { tab: () => false, data: env.data });
    await throws(() => springer.fetchAll(later), 'signed-out');
    equal(later.tabs.length, 0);
    const renewed = fakeEnv(respond, { tab: () => (site.signedIn = true) });
    equal([(await springer.fetchAll(renewed)).manuscripts, renewed.tabs.length, renewed.data.tabAt], [[], 1, 0]);
  });
});

// ---------- Science ----------

const S_ORIGIN = 'https://cts.sciencemag.org';
const S_TASKS = `${S_ORIGIN}/scc/api/article/tasks/external`;
const S_TOKEN = 'aaa.bbb-ccc.ddd_eee';
// 字段名是从网站自己的页面脚本里读的，数值是编的
const sTask = (number, status, over = {}) => ({ manuscriptNumber: number, role: 'author', publicationName: 'Science Examples', articleType: 'Research Article', articleTitle: `Paper ${number}`, firstAuthorName: 'A. Author', articleStatus: status, lastActivityDate: '2026-12-01T08:00:00Z', articleUUID: `uuid-${number}`, submissionActive: false, revisionActive: false, ...over });
const sEnv = (respond, cookie = S_TOKEN) => fakeEnv(respond, { cookies: { [`${S_ORIGIN}/scc/|TOKEN`]: cookie } });

suite('Science', () => {
  test('接口里的一行 → 稿件；审稿人身份的、还在填表的不算；等你交修改稿的归到「需修改」', () => {
    const ms = taskToManuscript(sTask('abc1234', 'Under Evaluation'));
    equal([ms.id, ms.ref, ms.journal, ms.title, ms.statusText, ms.url, ms.extra], ['science:uuid-abc1234', 'abc1234', 'Science Examples', 'Paper abc1234', 'Under Evaluation', `${S_ORIGIN}/scc/#/home`, { type: 'Research Article' }]);
    equal(new Date(ms.updatedAt).toISOString(), '2026-12-01T08:00:00.000Z');
    equal(resolveStage(taskToManuscript(sTask('r1', 'Revision Requested', { revisionActive: true }))), 'revision');
    equal(['Rejected', 'Rejected-Transferred'].map((status) => resolveStage(taskToManuscript(sTask('x1', status)))), ['rejected', 'rejected']);
    equal([taskToManuscript(sTask('v1', 'Under Review', { role: 'reviewer' })), taskToManuscript(sTask('d1', 'Draft', { submissionActive: true })), taskToManuscript(sTask('', 'Draft')), taskToManuscript(null)], [null, null, null, null]);
    equal(taskToManuscript(sTask('c1', 'Under Evaluation', { role: 'Corresponding Author' })).ref, 'c1');
  });

  test('已登录：把页面存在 Cookie 里的令牌放进请求头，一次请求读全', async () => {
    const env = sEnv(() => ({ json: [sTask('abc1234', 'Under Evaluation'), sTask('abc1234', 'Under Evaluation'), sTask('v1', 'Under Review', { role: 'reviewer' })] }));
    const out = await science.fetchAll(env);
    equal([out.manuscripts.map((m) => m.ref), out.complete, out.warnings, env.calls.map((c) => c.url), env.calls[0].headers.token, env.cookiesRead], [['abc1234'], true, [], [S_TASKS], S_TOKEN, [`${S_ORIGIN}/scc/|TOKEN`]]);
    equal(JSON.stringify([env.data, env.logs]).includes(S_TOKEN), false, '令牌不留下来，也不写进记录');
    equal((await science.fetchAll(sEnv(() => ({ json: [] })))).manuscripts, []);
  });

  test('没有令牌、令牌不像样、网站不认：提醒登录，不开标签页；没令牌时一个请求都不发', async () => {
    for (const cookie of [null, '', 'not a token', '%E0%A4%A']) {
      const env = sEnv(() => ({ json: [] }), cookie);
      await throws(() => science.fetchAll(env), 'signed-out');
      equal([env.calls.length, env.tabs.length], [0, 0]);
    }
    const expired = sEnv(() => ({ status: 401, json: { errorCode: 2 } }));
    await throws(() => science.fetchAll(expired), 'signed-out');
    equal([expired.calls.length, expired.tabs.length], [1, 0]);
  });

  test('回答变样：算改版，不当成没有稿件', async () => {
    await throws(() => science.fetchAll(sEnv(() => ({ json: { tasks: [] } }))), 'changed');
    await throws(() => science.fetchAll(sEnv(() => ({ status: 500, text: 'oops' }))), 'changed');
    await throws(() => science.fetchAll(sEnv(() => ({ text: '<html><body>AAAS | Login</body></html>' }))), 'changed');
  });
});

suite('平台清单', () => {
  test('大平台要手动启用；Elsevier 和你添加的期刊网站默认启用，重复的只算一个', () => {
    const all = allProviders({ aipSites: ['jap.peerx-press.org', 'JAP', 'not a site!'], scicloudSites: ['LPE', 'LPE', '../x'], elsevierTracks: [U1] });
    equal(all.map((p) => p.id), ['wiley', 'mdpi', 'optica', 'elsevier', 'ieee', 'springer', 'science', 'aip:jap.peerx-press.org', 'scicloud:LPE']);
    equal(all.map((p) => isEnabled(p, undefined)), [false, false, false, true, false, false, false, true, true]);
    equal(all.filter((p) => p.untested).map((p) => p.id), ['springer', 'science'], '没用真实账号验证过的要标出来');
    const list = all.filter((p) => !['ieee', 'springer', 'science', 'scicloud:LPE'].includes(p.id));
    equal([list[3].tracks, list[3].noLogin, list[3].credentialIds, list[3].userPages.test('https://track.authorhub.elsevier.com/')], [[U1], true, [], false]);
    equal(allProviders({}).map((p) => p.id), ['wiley', 'mdpi', 'optica', 'elsevier', 'ieee', 'springer', 'science'], '没加链接时 Elsevier 也在，卡片上才有地方加');
    equal([enabledProviders({}, {}).map((p) => p.id), enabledProviders({ elsevierTracks: [U1] }, {}).map((p) => p.id)], [[], ['elsevier']], '没加链接时不去查，也不排定时');
    equal(enabledProviders({ elsevierTracks: [U1] }, { elsevier: { enabled: false } }), []);
    equal(list[4].credentialIds, ['aip:jap.peerx-press.org', 'aip']);
    ok(list[4].userPages.test(`${A}/cgi-bin/main.plex?form_type=home`));
    equal(list[4].userPages.test('https://jap.peerx-press.org.evil.example/cgi-bin/main.plex'), false);
    equal([list[2].userPages.test(`${P}/Author`), list[2].userPages.test(`${P}/Account/Login`)], [true, false]);
  });
});
