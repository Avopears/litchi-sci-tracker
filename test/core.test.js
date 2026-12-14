import { merge, GONE_AFTER } from '../src/core/merge.js';
import { arrange, cleanLayout, nudge, place } from '../src/core/layout.js';
import { looksLikeChallenge } from '../src/core/net.js';
import { authAfter, authBefore, burned, nextRun } from '../src/core/policy.js';
import { classify, resolveStage } from '../src/core/stage.js';
import { DAY, HOUR, MINUTE, parseDate, plain } from '../src/core/util.js';
import { equal, html, ok, suite, test, throws } from './harness.js';
import { EN } from '../src/core/i18n-en.js';
import { resolveLang, setLang, t, tx } from '../src/core/i18n.js';
import { ago, applyTheme, clock, mountTools, statusOf, translatePage } from '../src/ui/common.js';
import { cardDrag, rowDrag } from '../src/ui/drag.js';

suite('状态归类', () => {
  const cases = {
    // MDPI
    'Pending review': 'review',
    'Under review': 'review',
    'Pending major revisions': 'revision',
    'Pending minor revisions': 'revision',
    'Revised version received': 'editor',
    'Pending editor decision': 'decision',
    'Pending author proof': 'production',
    'Pending English editing': 'production',
    'Website online': 'published',
    'Reject and encourage resubmission': 'rejected',
    'Pre-check': 'editor',
    // Wiley
    'Awaiting Reviewer Scores': 'review',
    'Awaiting AE Recommendation': 'decision',
    'Awaiting EIC Decision': 'decision',
    'With Editor': 'editor',
    'Revision Requested': 'revision',
    'In Production': 'production',
    'Submitted': 'submitted',
    'Accepted': 'accepted',
    'Published': 'published',
    // AIP
    'Contacting Potential Reviewers': 'review',
    'Waiting for Reviewer Assignment': 'review',
    'Waiting for Revision': 'revision',
    'Initial QC Started': 'editor',
    'Manuscript Under Consideration': 'editor',
    'Ready for Decision': 'decision',
    'Review Complete': 'decision',
    // 容易判反的
    'Reviewer agreed to review': 'review',
    'Reviewer declined': 'review',
    'Not accepted': 'rejected',
    'Reject & Resubmit': 'revision',
    'Withdrawn by author': 'withdrawn',
    'Rejected': 'rejected',
    'Something nobody has seen': 'unknown',
    '': 'unknown',
  };
  for (const [text, stage] of Object.entries(cases)) test(`${text || '（空）'} → ${stage}`, () => equal(classify(text), stage));

  test('适配器明确给的阶段优先于文字', () => equal(resolveStage({ statusText: 'Under review', stage: 'published' }), 'published'));
  test('文字认不出时才用提示', () => {
    equal(resolveStage({ statusText: 'Processing', stageHint: 'production' }), 'production');
    equal(resolveStage({ statusText: 'Withdrawn', stageHint: 'rejected' }), 'withdrawn');
  });
});

suite('日期和文字', () => {
  const ymd = (t) => {
    const d = new Date(t);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  };
  test('2026-03-05', () => equal(ymd(parseDate('2026-03-05')), [2026, 3, 5]));
  test('05-Mar-2026', () => equal(ymd(parseDate('05-Mar-2026')), [2026, 3, 5]));
  test('5 March 2026', () => equal(ymd(parseDate('5 March 2026')), [2026, 3, 5]));
  test('March 5, 2026', () => equal(ymd(parseDate('March 5, 2026')), [2026, 3, 5]));
  test('ISO 时间', () => equal(parseDate('2026-03-05T10:00:00Z'), Date.UTC(2026, 2, 5, 10)));
  test('秒级时间戳换成毫秒', () => equal(parseDate(1700000000), 1700000000000));
  test('认不出的返回 null', () => {
    equal(parseDate('soon'), null);
    equal(parseDate(''), null);
    equal(parseDate('2026-02-31'), null);
  });
  test('去掉标签和转义符', () => equal(plain('  A <i>new</i>   model &amp; test &#946; '), 'A new model & test β'));
});

suite('重试时间', () => {
  const base = { now: 1000, intervalMs: HOUR, random: () => 0.5 };
  test('成功：过一个间隔', () => equal(nextRun('ok', base), 1000 + HOUR));
  test('网络问题：十分钟后，逐次加倍，不超过间隔', () => {
    equal(nextRun('network', { ...base, fails: 1 }), 1000 + 10 * MINUTE);
    equal(nextRun('network', { ...base, fails: 2 }), 1000 + 20 * MINUTE);
    equal(nextRun('network', { ...base, fails: 9 }), 1000 + HOUR);
  });
  test('被拦截：半小时起', () => equal(nextRun('blocked', { ...base, fails: 1 }), 1000 + 30 * MINUTE));
  test('登录失效、有账号：两小时后再自动登录', () => equal(nextRun('signed-out', { ...base, hasCredential: true }), 1000 + 2 * HOUR));
  test('登录失效、没账号：半天后再看', () => equal(nextRun('signed-out', base), 1000 + 12 * HOUR));

  test('登录记录：连续两轮登录不上就停用这个账号', () => {
    let auth = authBefore(undefined, { savedAt: 5 });
    equal(burned(auth), false);
    auth = authAfter(auth, { used: true, rejected: false }, 'signed-out');
    equal(burned(auth), false);
    auth = authAfter(auth, { used: true, rejected: false }, 'signed-out');
    equal(burned(auth), true);
  });
  test('登录记录：网站明说密码不对，一次就停', () => equal(burned(authAfter({ savedAt: 5, fails: 0 }, { used: true, rejected: true }, 'rejected')), true));
  test('登录记录：登录成功清零；没用到密码不变；网络问题不算', () => {
    equal(authAfter({ savedAt: 5, fails: 1 }, { used: true, rejected: false }, 'ok').fails, 0);
    equal(authAfter({ savedAt: 5, fails: 1 }, { used: false, rejected: false }, 'signed-out').fails, 1);
    equal(authAfter({ savedAt: 5, fails: 1 }, { used: true, rejected: false }, 'network').fails, 1);
  });
  test('登录记录：重新保存账号后从零算', () => equal(authBefore({ savedAt: 5, fails: 2 }, { savedAt: 9 }), { savedAt: 9, fails: 0 }));
});

suite('合并结果', () => {
  const now = 1_800_000_000_000;
  const found = (over = {}) => ({ id: 'x:1', journal: 'J', ref: 'R-1', title: 'T', statusText: 'Under review', submittedAt: now - DAY, ...over });

  test('第一次查：只入库，不提醒', () => {
    const { next, changes } = merge({}, 'x', [found()], { now, first: true });
    equal(changes.length, 0);
    equal([next['x:1'].stage, next['x:1'].active, next['x:1'].provider, !!next['x:1'].unread], ['review', true, 'x', false]);
  });
  test('之后出现的新稿件会提醒', () => {
    const { changes, next } = merge({}, 'x', [found()], { now });
    equal(changes.map((c) => c.kind), ['new']);
    equal(next['x:1'].unread, true);
  });
  test('很久以前投的、已结束的，补录时不提醒', () => {
    equal(merge({}, 'x', [found({ submittedAt: now - 200 * DAY })], { now }).changes.length, 0);
    equal(merge({}, 'x', [found({ statusText: 'Published' })], { now }).changes.length, 0);
  });
  test('状态变化：记进历史并提醒', () => {
    const first = merge({}, 'x', [found()], { now, first: true }).next;
    const { next, changes } = merge(first, 'x', [found({ statusText: 'Pending major revisions' })], { now: now + HOUR });
    equal(changes.map((c) => [c.kind, c.from]), [['status', 'Under review']]);
    equal([next['x:1'].stage, next['x:1'].history.length, next['x:1'].changedAt, next['x:1'].unread], ['revision', 2, now + HOUR, true]);
  });
  test('状态没变（只是大小写、空格不同）不提醒', () => {
    const first = merge({}, 'x', [found()], { now, first: true }).next;
    equal(merge(first, 'x', [found({ statusText: ' under  Review ' })], { now: now + HOUR }).changes.length, 0);
  });
  test('适配器说已结束，就不算进行中', () => {
    const { next } = merge({}, 'x', [found({ statusText: 'Something odd', active: false })], { now, first: true });
    equal([next['x:1'].stage, next['x:1'].active], ['unknown', false]);
  });
  test('空值不盖掉已有的信息', () => {
    const first = merge({}, 'x', [found()], { now, first: true }).next;
    const { next } = merge(first, 'x', [found({ title: '', journal: undefined })], { now: now + HOUR });
    equal([next['x:1'].title, next['x:1'].journal], ['T', 'J']);
  });
  test(`连续 ${GONE_AFTER} 次查全了都没出现，才算消失`, () => {
    let all = merge({}, 'x', [found()], { now, first: true }).next;
    for (let i = 1; i < GONE_AFTER; i++) {
      const out = merge(all, 'x', [], { now: now + i });
      equal(out.changes.length, 0);
      all = out.next;
      equal([all['x:1'].missed, !!all['x:1'].gone], [i, false]);
    }
    const out = merge(all, 'x', [], { now: now + 99 });
    equal(out.changes.map((c) => c.kind), ['gone']);
    equal([out.next['x:1'].gone, out.next['x:1'].active], [true, false]);
  });
  test('没查全的那次不计入', () => {
    const all = merge({}, 'x', [found()], { now, first: true }).next;
    equal(merge(all, 'x', [], { now, complete: false }).next['x:1'].missed, undefined);
  });
  test('又出现了：重新算', () => {
    let all = merge({}, 'x', [found()], { now, first: true }).next;
    all = merge(all, 'x', [], { now }).next;
    all = merge(all, 'x', [found()], { now }).next;
    equal([all['x:1'].missed, all['x:1'].gone], [0, false]);
  });
  test('别的平台的记录不受影响', () => {
    const all = merge({}, 'y', [found({ id: 'y:1' })], { now, first: true }).next;
    const { next } = merge(all, 'x', [], { now });
    equal(next['y:1'].missed, undefined);
  });
});

suite('拦截页识别', () => {
  test('Cloudflare 验证页', () => ok(looksLikeChallenge(403, '<title>Just a moment...</title>')));
  test('接口自己的 403 JSON 不算', () => equal(looksLikeChallenge(403, '{"success":false,"message":"Access Denied."}'), false));
  test('普通的 403 页面不算', () => equal(looksLikeChallenge(403, '<h1>Forbidden</h1>'), false));
  test('200 的页面不算', () => equal(looksLikeChallenge(200, 'Just a moment'), false));
});

// ---------- 语言 ----------

const CJK = /[\u4e00-\u9fff]/;
/** 同步读一个项目文件（测试里的 fetch 可能被换成假的，XHR 不受影响）。 */
function readFile(path) {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', `${path}${path.includes('?') ? '&' : '?'}t=${Date.now()}`, false);
  xhr.send();
  return xhr.status === 200 ? xhr.responseText : '';
}
/** src 下面所有 .js 文件（靠测试服务器的目录页列出来）。 */
function sourceFiles(dir = '../src/') {
  const links = [...readFile(dir).matchAll(/href="([^"?#]+)"/g)].map((m) => m[1]).filter((href) => !href.startsWith('.') && !href.startsWith('/'));
  return links.flatMap((href) => (href.endsWith('/') ? sourceFiles(dir + href) : href.endsWith('.js') ? [dir + href] : []));
}
/** 一段 JS 里所有的字符串：注释和正则不算，模板字符串里的 ${…} 记成 {}。 */
function stringsIn(code) {
  const out = [];
  let i = 0;
  let last = '';
  let word = '';
  const unescape = (s) => s.replace(/\\(n|[\s\S])/g, (_, c) => (c === 'n' ? '\n' : c));
  const quoted = (quote) => {
    let s = '';
    for (i++; i < code.length && code[i] !== quote; i++) s += code[i] === '\\' ? code[i] + code[++i] : code[i];
    i++;
    return unescape(s);
  };
  const template = () => {
    let s = '';
    i++;
    while (i < code.length && code[i] !== '`') {
      if (code[i] === '\\') s += code[i++] + code[i++];
      else if (code[i] === '$' && code[i + 1] === '{') {
        i += 2;
        block();
        s += '{}';
      } else s += code[i++];
    }
    i++;
    return unescape(s);
  };
  const regex = () => {
    let inClass = false;
    for (i++; i < code.length; i++) {
      if (code[i] === '\\') i++;
      else if (code[i] === '[') inClass = true;
      else if (code[i] === ']') inClass = false;
      else if (code[i] === '/' && !inClass) break;
      else if (code[i] === '\n') break;
    }
    i++;
  };
  /** 读到配对的 } 为止（最外层读到文件结束）。 */
  function block() {
    let depth = 0;
    while (i < code.length) {
      const c = code[i];
      if (c === '/' && code[i + 1] === '/') i = code.indexOf('\n', i) < 0 ? code.length : code.indexOf('\n', i);
      else if (c === '/' && code[i + 1] === '*') i = code.indexOf('*/', i) + 2;
      else if (c === "'" || c === '"') (out.push(quoted(c)), (last = 'x'), (word = ''));
      else if (c === '`') (out.push(template()), (last = 'x'), (word = ''));
      else if (c === '/' && (!last || '(,=:[!&|?{};+-*<>~^%'.includes(last) || /^(return|typeof|case|in|of|do|else|void|delete)$/.test(word))) (regex(), (last = 'x'), (word = ''));
      else if (c === '{') (depth++, i++, (last = c), (word = ''));
      else if (c === '}') {
        i++;
        if (!depth--) return;
        last = c;
        word = '';
      } else {
        if (/[\w$]/.test(c)) word = /[\w$]/.test(code[i - 1] || '') ? word + c : c;
        else if (!/\s/.test(c)) word = '';
        if (!/\s/.test(c)) last = /[\w$]/.test(c) ? 'x' : c;
        i++;
      }
    }
  }
  block();
  return out;
}
const canon = (s) => s.replace(/\{\w*(:\w+)?\}/g, '{}');

suite('语言', () => {
  const during = (language, fn) => {
    setLang(language);
    try {
      return fn();
    } finally {
      setLang('zh');
    }
  };

  test('跟随系统：浏览器是中文用中文，别的用英文；手动选了就按选的', () => {
    equal([resolveLang('auto', 'zh-CN'), resolveLang('auto', 'zh'), resolveLang('auto', 'en-US'), resolveLang('auto', 'de'), resolveLang(undefined, 'zh-TW')], ['zh', 'zh', 'en', 'en', 'zh']);
    equal([resolveLang('en', 'zh-CN'), resolveLang('zh', 'en-US'), resolveLang('fr', 'en-US')], ['en', 'zh', 'en']);
  });

  test('界面文字：中文原样；英文查对照表，变量填进去，复数加 s；表里没有的显示原文', () => {
    equal([t('现在查'), t('已结束 {n} 篇', { n: 3 }), t('没有的句子')], ['现在查', '已结束 3 篇', '没有的句子']);
    equal(during('en', () => [t('现在查'), t('已结束 {n} 篇', { n: 3 }), t('{n} 篇', { n: 1 }), t('{n} 篇', { n: 2 }), t('没有的句子'), t('查一次')]), ['Check now', '3 finished', '1 manuscript', '2 manuscripts', '没有的句子', '']);
  });

  test('存下来的中文提示：显示时才翻译，带变量的、套着另一句的都认；不是中文的和标题不动', () => {
    const samples = ['连不上 susy.mdpi.com', 'MDPI 的共同作者页没读到：连不上 susy.mdpi.com', 'MDPI 的 Dashboard 没读到（HTTP 502）', 'Under Review（审稿人已接受 2，已审回 0）', '审稿阶段可能已结束（追踪页已查不到）', '3 篇（接口返回 4 条）；状态：Under review、Accept', '稿件超过 100 篇，只读了最近的 100 篇', '用保存的账号登录 MDPI，2 次都没成功。为了不让账号被锁，不会再自动登录。 请在设置里核对后重新保存账号，或者自己去网站登录一次。', 'Under Review', '一个没见过的句子'];
    equal(samples.map((s) => tx(s)), samples, '中文模式下原样');
    equal(
      during('en', () => samples.map((s) => tx(s))),
      [
        'Cannot reach susy.mdpi.com',
        'MDPI: could not read the co-authored page: Cannot reach susy.mdpi.com',
        'MDPI: could not read the Dashboard (HTTP 502)',
        'Under Review (reviewers accepted: 2, reviews in: 0)',
        'Review has probably ended (no longer on the tracking page)',
        '3 manuscripts (4 returned by the service); statuses: Under review, Accept',
        'More than 100 manuscripts; only the latest 100 were read',
        'Signing in to MDPI with the saved account failed 2 times. To keep the account from being locked, it will not be tried again automatically. Check the account in settings and save it again, or sign in on the site yourself.',
        'Under Review',
        '一个没见过的句子',
      ],
    );
  });

  test('对照表：英文里用到的变量，中文那边都有', () => {
    const bad = Object.entries(EN).filter(([zh, en]) => [...en.matchAll(/\{(?:s:)?(\w+)\}/g)].some((m) => !zh.includes(`{${m[1]}}`)));
    equal(bad.map(([zh]) => zh), []);
  });

  test('源码里的每一句中文都有英文（新加了文字忘了翻译，这里会报出来）', () => {
    const files = sourceFiles().filter((file) => !file.endsWith('i18n-en.js'));
    ok(files.length > 25, `只找到 ${files.length} 个源文件`);
    const keys = new Set(Object.keys(EN).map(canon));
    const covered = (text) => keys.has(text) || keys.has(`{}${text}`) || keys.has(`${text}{}`);
    const missing = [];
    let seen = 0;
    for (const file of files) {
      for (const text of stringsIn(readFile(file))) {
        if (!CJK.test(text)) continue;
        seen++;
        if (!covered(canon(text))) missing.push(`${file.replace('../src/', '')}: ${text}`);
      }
    }
    equal(missing, []);
    ok(seen > 200, `只扫到 ${seen} 句中文，扫描多半坏了`);
    // 扫描器自己也要对：注释、正则里的不算，模板里的变量记成 {}，套在变量里的字符串也要找出来
    equal(stringsIn("const a = '甲'; // '注释'\nconst b = /['\"]乙/.test(x) ? `丙 ${n} 丁 ${list.join('、') || '戊'}` : \"己\"; /* '庚' */"), ['甲', '、', '戊', '丙 {} 丁 {}', '己']);
  });

  test('网页里写死的文字：英文模式下一个中文都不剩，中文模式下不动', () => {
    for (const page of ['options.html', 'popup.html']) {
      const source = readFile(`../src/ui/${page}`);
      const zh = html(source);
      translatePage(zh);
      equal(zh.body.innerHTML, html(source).body.innerHTML, `${page} 中文模式`);
      const en = html(source);
      during('en', () => translatePage(en));
      const left = [...en.body.querySelectorAll('*')].flatMap((node) => [...[...node.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue.trim()), node.getAttribute('title'), node.getAttribute('placeholder'), node.getAttribute('aria-label')]).filter((text) => text && CJK.test(text));
      equal([left, CJK.test(en.title)], [[], false], `${page} 英文模式`);
    }
  });

  test('时间和状态的短句跟着语言走', () => {
    const now = Date.now();
    equal([ago(now - 5 * 60000, now), ago(now - 3 * 3600000, now), ago(now - 2 * 86400000, now), statusOf({ status: 'signed-out' })[1]], ['5 分钟前', '3 小时前', '2 天前', '需要登录']);
    equal(during('en', () => [ago(now - 5 * 60000, now), ago(now - 3 * 3600000, now), ago(now - 2 * 86400000, now), ago(now, now), statusOf({ status: 'signed-out' })[1], statusOf({ status: 'ok', okAt: now })[1]]), ['5 min ago', '3 h ago', '2 d ago', 'just now', 'Sign-in needed', 'OK · checked just now']);
    equal(during('en', () => clock(new Date(2026, 0, 5, 9, 7).getTime())), 'Jan 5 09:07');
    equal(clock(new Date(2026, 0, 5, 9, 7).getTime()), '1月5日 09:07');
  });
});

suite('标志', () => {
  test('每个标志都是干净的 SVG：能解析，只有图形，没有脚本、外链和事件', async () => {
    const { LOGOS } = await import('../src/ui/logos.js');
    equal(Object.keys(LOGOS), ['wiley', 'mdpi', 'elsevier', 'ieee', 'springer']);
    for (const [kind, text] of Object.entries(LOGOS)) {
      const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
      equal([svg.nodeName, /^[\d. -]+$/.test(svg.getAttribute('viewBox') || '')], ['svg', true], kind);
      const nodes = [...svg.querySelectorAll('*')];
      ok(nodes.some((n) => n.nodeName === 'path'), kind);
      equal([...new Set(nodes.map((n) => n.nodeName))].filter((n) => !['g', 'path', 'polygon'].includes(n)), [], kind);
      equal([...new Set(nodes.flatMap((n) => n.getAttributeNames()))].filter((a) => !['d', 'points', 'style', 'transform'].includes(a)), [], kind);
      ok(!/url\(|@import|javascript:|expression\(/i.test(text), kind);
    }
  });
});

suite('主题', () => {
  const readSource = (path) => {
    const request = new XMLHttpRequest();
    request.open('GET', path, false);
    request.send();
    return request.responseText;
  };

  test('浅色、深色照设置来；跟随系统时看系统', () => {
    const root = document.documentElement;
    const before = [root.dataset.theme, localStorage.getItem('litchi-theme')];
    try {
      equal([applyTheme('dark'), root.dataset.theme, localStorage.getItem('litchi-theme')], ['dark', 'dark', 'dark']);
      equal([applyTheme('light'), root.dataset.theme, localStorage.getItem('litchi-theme')], ['light', 'light', 'light']);
      const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      equal([applyTheme('auto'), root.dataset.theme], [system, system]);
      equal([applyTheme('neon'), localStorage.getItem('litchi-theme')], [system, 'auto'], '不认识的值当成跟随系统');
    } finally {
      if (before[0]) root.dataset.theme = before[0];
      else delete root.dataset.theme;
      if (before[1] == null) localStorage.removeItem('litchi-theme');
      else localStorage.setItem('litchi-theme', before[1]);
    }
  });

  test('样式表只认 data-theme，两个页面都在样式表之前载入 theme.js', () => {
    const css = readSource('../src/ui/ui.css');
    ok(!css.includes('prefers-color-scheme'), '样式表里不能再用媒体查询分深浅，否则手动指定不生效');
    ok(css.includes(':root[data-theme="dark"]'));
    for (const page of ['options', 'popup']) {
      const text = readSource(`../src/ui/${page}.html`);
      const [script, sheet] = [text.indexOf('<script src="theme.js"></script>'), text.indexOf('<link rel="stylesheet"')];
      ok(script > 0 && script < sheet, page);
    }
  });

  test('右上角是两个图标按钮：主题的图标就是当前主题，点开各有三个选项', () => {
    const root = document.documentElement;
    const before = [root.dataset.theme, localStorage.getItem('litchi-theme')];
    const box = document.createElement('div');
    document.body.append(box);
    try {
      mountTools(box, { theme: 'dark', lang: 'zh' });
      const [theme, language] = box.querySelectorAll('details.pick');
      equal([box.children.length, theme.querySelector('summary').title, language.querySelector('summary').title], [2, '主题', '语言']);
      equal([theme.querySelector('summary').textContent, !!theme.querySelector('summary svg.icon'), !!language.querySelector('summary svg.icon')], ['', true, true], '按钮上只有图标');
      const options = (pick) => [...pick.querySelectorAll('.menu button')].map((b) => b.textContent + (b.getAttribute('aria-checked') === 'true' ? '✓' : ''));
      equal([options(theme), options(language)], [['跟随系统', '浅色', '深色✓'], ['跟随浏览器', '中文✓', 'English']]);
      equal(root.dataset.theme, 'dark');
      // 点开一个，另一个收起；点别处都收起
      theme.open = true;
      language.querySelector('summary').click();
      language.dispatchEvent(new Event('toggle'));
      equal([theme.open, language.open], [false, true]);
      document.body.click();
      equal([theme.open, language.open], [false, false]);
      const first = box.firstChild;
      mountTools(box, { theme: 'dark', lang: 'zh' });
      ok(box.firstChild === first, '设置没变就不重画');
      mountTools(box, { theme: 'light', lang: 'zh' });
      equal([box.firstChild === first, root.dataset.theme], [false, 'light']);

      // 设置页多一个字号按钮：四档，马上生效，记一份副本；不认识的值当成标准
      const sizeBefore = [root.dataset.size, localStorage.getItem('litchi-size')];
      try {
        mountTools(box, { theme: 'light', lang: 'zh', textSize: 'large' }, { withSize: true });
        const size = box.querySelectorAll('details.pick')[2];
        equal([box.children.length, size.querySelector('summary').title, options(size)], [3, '字号', ['小', '标准', '大✓', '特大']]);
        equal([root.dataset.size, localStorage.getItem('litchi-size')], ['large', 'large']);
        mountTools(box, { theme: 'light', lang: 'zh', textSize: 'huge' }, { withSize: true });
        equal([root.dataset.size, options(box.querySelectorAll('details.pick')[2])[1]], ['normal', '标准✓']);
        mountTools(box, { theme: 'light', lang: 'zh', textSize: 'small' });
        equal([box.children.length, root.dataset.size], [2, 'normal'], '弹窗没有字号按钮，也不改字号');
      } finally {
        if (sizeBefore[0]) root.dataset.size = sizeBefore[0];
        else delete root.dataset.size;
        if (sizeBefore[1] == null) localStorage.removeItem('litchi-size');
        else localStorage.setItem('litchi-size', sizeBefore[1]);
      }
    } finally {
      box.remove();
      if (before[0]) root.dataset.theme = before[0];
      else delete root.dataset.theme;
      if (before[1] == null) localStorage.removeItem('litchi-theme');
      else localStorage.setItem('litchi-theme', before[1]);
    }
  });
});

suite('卡片排序', () => {
  const cards = (...pairs) => pairs.map(([id, weight]) => ({ id, weight }));

  test('没排过：每张卡片放进当前较矮的一列', () => {
    equal(arrange(cards(['a', 6], ['b', 2], ['c', 2], ['d', 2]), null), [['a'], ['b', 'c', 'd']]);
    equal(arrange([], null), [[], []]);
  });

  test('排过：照存下来的来；没显示的跳过，新来的接在较矮的一列后面', () => {
    const saved = [['c', 'gone', 'a'], ['b']];
    equal(arrange(cards(['a', 2], ['b', 2], ['c', 2]), saved), [['c', 'a'], ['b']]);
    equal(arrange(cards(['a', 2], ['b', 2], ['c', 2], ['new', 2]), saved), [['c', 'a'], ['b', 'new']]);
    equal(arrange(cards(['a', 2], ['new', 2]), saved), [['a'], ['new']], 'b、c 这时没显示');
  });

  test('存下来的排法不成样子就当没排过；重复的、不是文字的丢掉', () => {
    equal([cleanLayout(null), cleanLayout('x'), cleanLayout([['a']]), cleanLayout([[], []]), cleanLayout([{}, []])], [null, null, null, null, null]);
    equal(cleanLayout([['a', 'a', 5, '', 'b'], ['b', 'c', null]]), [['a', 'b'], ['c']]);
    equal(cleanLayout([Array.from({ length: 300 }, (_, i) => `p${i}`), ['z']]).flat().length, 200);
  });

  test('挪一张卡片：第一次拖就把眼前的排法整个记下来', () => {
    const shown = [['a', 'b'], ['c', 'd']];
    equal(place(null, shown, 'a', 1, 1), [['b'], ['c', 'a', 'd']]);
    equal(place(null, shown, 'a', 1, 0), [['b'], ['a', 'c', 'd']]);
    equal(place(null, shown, 'a', 1, 9), [['b'], ['c', 'd', 'a']]);
    equal(place(null, shown, 'b', 0, 0), [['b', 'a'], ['c', 'd']], '本列里往上挪');
    equal(place(null, shown, 'a', 0, 1), [['b', 'a'], ['c', 'd']], '本列里往下挪');
    equal(place(null, [['a'], []], 'a', 1, 0), [[], ['a']], '挪进空的一列');
  });

  test('挪一张卡片：没显示的平台留在原来记的位置', () => {
    // 存着 hidden1、hidden2，眼下只显示 a、b、c
    const saved = [['hidden1', 'a', 'b'], ['hidden2', 'c']];
    const shown = arrange(cards(['a', 1], ['b', 1], ['c', 1]), saved);
    equal(shown, [['a', 'b'], ['c']]);
    equal(place(saved, shown, 'c', 0, 1), [['hidden1', 'a', 'c', 'b'], ['hidden2']]);
    equal(place(saved, shown, 'a', 1, 1), [['hidden1', 'b'], ['hidden2', 'c', 'a']]);
    equal(place(saved, shown, 'b', 1, 0), [['hidden1', 'a'], ['hidden2', 'b', 'c']]);
    // 挪完再排一遍，页面上就是刚才放的样子
    equal(arrange(cards(['a', 1], ['b', 1], ['c', 1]), place(saved, shown, 'c', 0, 0)), [['c', 'a', 'b'], []]);
  });

  test('方向键：上下在本列里换，左右换到另一列，到头了不动', () => {
    const shown = [['a', 'b', 'c'], ['d']];
    equal([nudge(shown, 'a', 'ArrowUp'), nudge(shown, 'c', 'ArrowDown'), nudge(shown, 'a', 'ArrowLeft'), nudge(shown, 'd', 'ArrowRight'), nudge(shown, 'zz', 'ArrowUp')], [null, null, null, null, null]);
    equal([nudge(shown, 'b', 'ArrowUp'), nudge(shown, 'b', 'ArrowDown')], [{ side: 0, index: 0 }, { side: 0, index: 2 }]);
    equal([nudge(shown, 'a', 'ArrowRight'), nudge(shown, 'c', 'ArrowRight'), nudge(shown, 'd', 'ArrowLeft')], [{ side: 1, index: 0 }, { side: 1, index: 1 }, { side: 0, index: 0 }]);
    // 按一下「下」再按一下「上」，回到原样
    const down = nudge(shown, 'a', 'ArrowDown');
    equal(place(null, shown, 'a', down.side, down.index), [['b', 'a', 'c'], ['d']]);
  });

  // 真的在页面上拖一遍：两列各 200 宽，卡片 50 高（顶上那一条 20 高），钉在窗口左上角好算坐标
  const stage = () => {
    const style = document.createElement('style');
    style.textContent = '.t-drag{position:fixed;left:0;top:0;display:flex;width:400px}.t-drag .col{width:200px}.t-drag .provider{height:50px}.t-drag .head{height:20px}.t-drag .provider.dragging{position:fixed;left:0;top:0}.t-drag.sorting .col:empty{min-height:50px}';
    const box = document.createElement('div');
    box.className = 't-drag';
    box.innerHTML = ['ab', 'c'].map((ids) => `<div class="col">${[...ids].map((id) => `<div class="provider" data-id="${id}"><div class="head"><button class="grip"></button><button class="other">x</button></div></div>`).join('')}</div>`).join('');
    document.body.append(style, box);
    const seen = { drops: [], states: [], keys: [] };
    cardDrag(box, { onDrop: (...args) => seen.drops.push(args), onState: (active) => seen.states.push(active), onNudge: (...args) => seen.keys.push(args) });
    const point = (type, target, x, y, extra = {}) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, pointerType: 'mouse', clientX: x, clientY: y, ...extra }));
    const order = () => [...box.querySelectorAll('.col')].map((col) => [...col.querySelectorAll('.provider')].map((card) => card.dataset.id).join(''));
    const card = (id) => box.querySelector(`[data-id="${id}"]`);
    return { box, seen, point, order, card, settle: () => new Promise((r) => setTimeout(r, 260)), done: () => (style.remove(), box.remove()) };
  };

  test('拖：按住顶上那一条拖到另一列，松手后落在虚线框的位置', async () => {
    const { box, seen, point, order, card, settle, done } = stage();
    try {
      point('pointerdown', card('a').querySelector('.head'), 100, 10);
      point('pointermove', document, 102, 12);
      equal([seen.states, !!box.querySelector('.drop-slot')], [[], false], '只挪了一点点，不算拖');
      point('pointermove', document, 300, 90);
      equal([seen.states, box.classList.contains('sorting'), card('a').classList.contains('dragging')], [[true], true, true]);
      ok(box.querySelectorAll('.col')[1].lastElementChild.classList.contains('drop-slot'), '虚线框在第二列的 c 下面');
      point('pointermove', document, 300, 10);
      ok(box.querySelectorAll('.col')[1].firstElementChild.classList.contains('drop-slot'), '往上拖过 c 的一半，虚线框到 c 上面');
      point('pointermove', document, 300, 90);
      point('pointerup', document, 300, 90);
      await settle();
      equal([order(), seen.drops, seen.states], [['b', 'ca'], [['a', 1, 1]], [true, false]]);
      equal([!!box.querySelector('.drop-slot'), box.classList.contains('sorting'), card('a').classList.contains('dragging'), card('a').style.transform], [false, false, false, '']);
    } finally {
      done();
    }
  });

  test('拖：本列里上下换；放回原处、按 Esc、按在按钮上都不算', async () => {
    const { box, seen, point, order, card, settle, done } = stage();
    try {
      // b 拖到 a 上面
      point('pointerdown', card('b').querySelector('.head'), 100, 60);
      point('pointermove', document, 100, 5);
      point('pointerup', document, 100, 5);
      await settle();
      equal([order(), seen.drops], [['ba', 'c'], [['b', 0, 0]]]);
      // 拖起来又放回原处
      point('pointerdown', card('b').querySelector('.head'), 100, 10);
      point('pointermove', document, 120, 20);
      point('pointerup', document, 120, 20);
      await settle();
      equal([order(), seen.drops.length], [['ba', 'c'], 1]);
      // 拖到一半按 Esc
      point('pointerdown', card('b').querySelector('.head'), 100, 10);
      point('pointermove', document, 300, 90);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      point('pointerup', document, 300, 90);
      await settle();
      equal([order(), seen.drops.length, !!box.querySelector('.drop-slot'), seen.states.at(-1)], [['ba', 'c'], 1, false, false]);
      // 按在别的按钮上：那是点按钮，不是拖
      const states = seen.states.length;
      point('pointerdown', card('a').querySelector('.other'), 150, 60);
      point('pointermove', document, 300, 90);
      point('pointerup', document, 300, 90);
      await settle();
      equal([order(), seen.states.length], [['ba', 'c'], states]);
      // 把手上按方向键
      card('a').querySelector('.grip').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      card('a').querySelector('.other').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      equal(seen.keys, [['a', 'ArrowRight']]);
    } finally {
      done();
    }
  });

  test('拖：松手那一下没收到（在窗口外松的）、切到别的窗口，都算取消；换了位置时先报位置再报拖完', async () => {
    const { box, seen, point, order, card, settle, done } = stage();
    try {
      point('pointerdown', card('a').querySelector('.head'), 100, 10);
      point('pointermove', document, 300, 90);
      ok(card('a').classList.contains('dragging'));
      point('pointermove', document, 300, 95, { buttons: 0 });
      equal([order(), seen.drops, seen.states, !!box.querySelector('.drop-slot'), card('a').classList.contains('dragging')], [['ab', 'c'], [], [true, false], false, false]);
      point('pointermove', document, 310, 95);
      equal(seen.states.length, 2, '已经结束了，后面的移动不再理会');

      point('pointerdown', card('a').querySelector('.head'), 100, 10);
      point('pointermove', document, 300, 90);
      window.dispatchEvent(new Event('blur'));
      equal([order(), seen.drops, seen.states.at(-1), box.classList.contains('sorting')], [['ab', 'c'], [], false, false]);

      // 调用者在 onDrop 里记下新排法，接着的 onState(false) 才重画：顺序反了卡片会闪回原处
      const calls = [];
      seen.drops.push = (args) => calls.push(`drop ${args.join(' ')}`);
      seen.states.push = (active) => calls.push(`state ${active}`);
      point('pointerdown', card('a').querySelector('.head'), 100, 10);
      point('pointermove', document, 300, 90);
      point('pointerup', document, 300, 90);
      await settle();
      equal([order(), calls], [['b', 'ca'], ['state true', 'drop a 1 1', 'state false']]);
    } finally {
      done();
    }
  });

  test('拖：把一列拖空了，还能再拖回去', async () => {
    const { seen, point, order, card, settle, done } = stage();
    try {
      point('pointerdown', card('c').querySelector('.head'), 300, 10);
      point('pointermove', document, 100, 200);
      point('pointerup', document, 100, 200);
      await settle();
      equal([order(), seen.drops.at(-1)], [['abc', ''], ['c', 0, 2]]);
      point('pointerdown', card('a').querySelector('.head'), 100, 10);
      point('pointermove', document, 300, 30);
      point('pointerup', document, 300, 30);
      await settle();
      equal([order(), seen.drops.at(-1)], [['bc', 'a'], ['a', 1, 0]]);
    } finally {
      done();
    }
  });

  // 作者信息的行：一串 30 高的行，行首是把手和一个别的图标按钮，后面是点了就复制的小格
  const rowStage = (ids = 'abc') => {
    const style = document.createElement('style');
    style.textContent = '.t-rows{position:fixed;left:0;top:0;width:300px}.t-rows .person{height:30px}.t-rows .person.dragging{position:fixed;left:0;top:0}';
    const box = document.createElement('div');
    box.className = 't-rows';
    box.innerHTML = [...ids].map((id) => `<div class="person" data-id="${id}"><div class="acts"><button class="icon-btn grip"></button><button class="icon-btn edit"></button></div><div class="cells"><button class="copy">${id}</button></div></div>`).join('');
    document.body.append(style, box);
    const seen = { drops: [], states: [], keys: [], clicks: 0 };
    box.addEventListener('click', () => seen.clicks++);
    rowDrag(box, { onDrop: (...args) => seen.drops.push(args), onState: (active) => seen.states.push(active), onNudge: (...args) => seen.keys.push(args) });
    const point = (type, target, x, y, extra = {}) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, pointerType: 'mouse', clientX: x, clientY: y, ...extra }));
    const order = () => [...box.querySelectorAll('.person')].map((row) => row.dataset.id).join('');
    const part = (id, selector) => box.querySelector(`[data-id="${id}"] ${selector}`);
    const click = (node) => node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return { box, seen, point, order, part, click, settle: () => new Promise((r) => setTimeout(r, 260)), done: () => (style.remove(), box.remove()) };
  };

  test('拖行：按住一行的小格也能拖；拖完那一下不算点击，之后照常能点', async () => {
    const { box, seen, point, order, part, click, settle, done } = rowStage();
    try {
      // c 拖到最上面：按在它的小格上
      point('pointerdown', part('c', '.copy'), 100, 75);
      point('pointermove', document, 101, 73);
      equal([seen.states, !!box.querySelector('.drop-slot')], [[], false], '只挪了一点点，不算拖');
      point('pointermove', document, 100, 40);
      equal([seen.states, box.classList.contains('sorting'), part('c', '.copy').closest('.person').classList.contains('dragging'), box.children[1].className], [[true], true, true, 'drop-slot'], '过了 b 的一半，虚线框到 b 上面');
      point('pointermove', document, 100, 5);
      equal(box.firstElementChild.className, 'drop-slot');
      point('pointerup', document, 100, 5);
      click(part('c', '.copy'));
      equal(seen.clicks, 0, '松手带出来的那一下点击被吃掉了');
      await settle();
      equal([order(), seen.drops, seen.states, !!box.querySelector('.drop-slot'), box.classList.contains('sorting')], ['cab', [['c', 0, 0]], [true, false], false, false]);
      click(part('c', '.copy'));
      equal(seen.clicks, 1, '之后点小格照常');

      // a 拖到最下面
      point('pointerdown', part('a', '.grip'), 10, 45);
      point('pointermove', document, 10, 200);
      point('pointerup', document, 10, 200);
      await settle();
      equal([order(), seen.drops.at(-1)], ['cba', ['a', 0, 2]]);

      // 拖到一半按 Esc：不动；手还按着，松开时落在原来那个小格上也不算点击
      point('pointerdown', part('c', '.copy'), 100, 15);
      point('pointermove', document, 100, 80);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      point('pointerup', document, 100, 15);
      click(part('c', '.copy'));
      await settle();
      equal([order(), seen.drops.length, seen.clicks, seen.states.at(-1), !!box.querySelector('.drop-slot')], ['cba', 2, 1, false, false]);
      // 没拖起来的就是普通的一下点击
      point('pointerdown', part('c', '.copy'), 100, 15);
      point('pointerup', document, 100, 15);
      click(part('c', '.copy'));
      equal(seen.clicks, 2);
    } finally {
      done();
    }
  });

  test('拖行：图标按钮上不算拖，触屏只有把手能拖，只有一行时不拖；把手上按方向键', async () => {
    const { box, seen, point, order, part, settle, done } = rowStage();
    try {
      point('pointerdown', part('a', '.edit'), 30, 15);
      point('pointermove', document, 30, 80);
      point('pointerup', document, 30, 80);
      point('pointerdown', part('a', '.copy'), 100, 15, { pointerType: 'touch' });
      point('pointermove', document, 100, 80, { pointerType: 'touch' });
      point('pointerup', document, 100, 80, { pointerType: 'touch' });
      await settle();
      equal([order(), seen.states], ['abc', []], '按在修改按钮上、手指按在小格上，都不是拖');
      point('pointerdown', part('a', '.grip'), 10, 15, { pointerType: 'touch' });
      point('pointermove', document, 10, 50, { pointerType: 'touch' });
      point('pointerup', document, 10, 50, { pointerType: 'touch' });
      await settle();
      equal([order(), seen.drops], ['bac', [['a', 0, 1]]], '手指按在把手上能拖');

      box.classList.add('single');
      point('pointerdown', part('b', '.copy'), 100, 15);
      point('pointermove', document, 100, 80);
      point('pointerup', document, 100, 80);
      await settle();
      equal([order(), seen.drops.length], ['bac', 1]);
      box.classList.remove('single');

      part('c', '.grip').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      part('c', '.copy').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      part('c', '.grip').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      equal(seen.keys, [['c', 'ArrowUp']]);
    } finally {
      done();
    }
  });
});

suite('账号导出和常用作者信息', () => {
  test('明文清单：一个平台一段，密码一个字不差地写出来', async () => {
    const { plainList } = await import('../src/ui/accounts.js');
    const accounts = [
      { site: 'MDPI', url: 'https://susy.mdpi.com/', username: 'someone@example.org', password: '=0012 pw', savedAt: new Date(2026, 11, 13).getTime() },
      { site: 'aip:x.peerx-press.org', url: '', username: 'u', password: 'p', savedAt: 0 },
    ];
    const lines = plainList(accounts, new Date(2026, 11, 14, 9, 5).getTime()).split('\r\n');
    equal([lines[0], lines[1], lines.slice(3)], ['Litchi 投稿追踪：保存的账号', '导出时间：2026-12-14 09:05', ['', 'MDPI', '  登录网址: https://susy.mdpi.com/', '  账号: someone@example.org', '  密码: =0012 pw', '  保存日期: 2026-12-13', '', 'aip:x.peerx-press.org', '  账号: u', '  密码: p', '']]);
  });

  test('作者信息：只留认得的几项，空白理一理，一项都没填的不要', async () => {
    const { cleanPerson, cleanPeople, MAX_PEOPLE } = await import('../src/core/people.js');
    equal(cleanPerson({ id: 'p1', name: '  Zhang \n San ', email: 'zs@example.org', affiliation: 5, extra: 'x' }), { id: 'p1', name: 'Zhang San', email: 'zs@example.org', affiliation: '', note: '' });
    equal([cleanPerson({ name: ' ' }), cleanPerson(null), cleanPerson('x')], [null, null, null]);
    ok(/^p\w+$/.test(cleanPerson({ id: '<bad id>', name: 'A' }).id), '编号不成样子就换一个');
    equal(cleanPerson({ name: 'x'.repeat(500) }).name.length, 120);
    equal(cleanPeople([{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }, 'junk', { id: 'c', email: 'c@example.org' }]).map((p) => p.id), ['a', 'c']);
    equal([cleanPeople('x'), cleanPeople(Array.from({ length: 80 }, (_, i) => ({ id: `p${i}`, name: `N${i}` }))).length], [[], MAX_PEOPLE]);
  });

  test('作者表格：列名中英文都认，没有列名按顺序，邮箱那一列自己找；引号、分隔符、编码都读得对', async () => {
    const { peopleFromTable, peopleToTable, tableRows, decodeText } = await import('../src/core/people.js');
    const zhang = { name: 'San Zhang', email: 'san.zhang@example.org', affiliation: 'School of Examples, Example University', note: '0000-0000-0000-0000' };
    // 有列名，列的顺序随便；带逗号的单位用引号包着；不认得的列不要
    equal(peopleFromTable('\uFEFF单位,E-mail,电话,姓名,ORCID\r\n"School of Examples, Example University",san.zhang@example.org,000,San Zhang,0000-0000-0000-0000\r\n\r\n,si.li@example.org,,,\r\n'), [
      zhang,
      { name: '', email: 'si.li@example.org', affiliation: '', note: '' },
    ]);
    // 没有列名：姓名、邮箱、单位、备注；Tab 分隔（从 Excel 里直接复制出来的就是这样）
    equal(peopleFromTable('San Zhang\tsan.zhang@example.org\tSchool of Examples, Example University\t0000-0000-0000-0000\nSi Li\tsi.li@example.org'), [zhang, { name: 'Si Li', email: 'si.li@example.org', affiliation: '', note: '' }]);
    // 没有列名、邮箱不在第二列：看哪一列有 @
    equal(peopleFromTable('si.li@example.org;Si Li;Department of Samples\nwu.wang@example.org;Wu Wang;')[0], { name: 'Si Li', email: 'si.li@example.org', affiliation: 'Department of Samples', note: '' });
    // 没有列名也没有邮箱：就按写明的顺序
    equal(peopleFromTable('Si Li,,Department of Samples')[0], { name: 'Si Li', email: '', affiliation: 'Department of Samples', note: '' });
    // 名和姓分开写的拼起来；中文名是姓在前、不空格
    equal(peopleFromTable('First name,Last name,Institution\nSan,Zhang,Example University\n').map((p) => p.name), ['San Zhang']);
    equal(peopleFromTable('姓,名\n张,三\n').map((p) => p.name), ['张三']);
    // 引号里的引号、换行
    equal(tableRows('a,"say ""hi""\nthere",c\n\n"",,\nlast'), [['a', 'say "hi"\nthere', 'c'], ['last']]);
    equal([peopleFromTable(''), peopleFromTable('\n\n'), peopleFromTable('姓名,邮箱\n')], [[], [], []]);
    equal([peopleFromTable(decodeText(new Uint8Array([0x50, 0x4b, 3, 4, 0, 1, 2, 255, 254]))), peopleFromTable('Si Li,\u0000x')], [[], []], '不是文字的文件不硬读');

    // 存出去再读回来，一个字不差
    const tricky = { name: 'Li, "Si"', email: 'si.li@example.org', affiliation: 'A\tB; C', note: '' };
    const table = peopleToTable([zhang, tricky], { name: '姓名', email: '邮箱', affiliation: '单位', note: '备注' });
    equal(table.split('\r\n')[0], '姓名,邮箱,单位,备注');
    equal(peopleFromTable(table), [zhang, tricky]);
    equal(peopleFromTable(peopleToTable([], { name: 'Name', email: 'Email', affiliation: 'Affiliation', note: 'Note' })), [], '空名单存出来只有列名');

    // 编码：UTF-8（带不带文件头）、Excel 中文版的 GBK、UTF-16
    const utf8 = new TextEncoder().encode('姓名,邮箱\n张三,zs@example.org');
    const gbk = new Uint8Array([0xd0, 0xd5, 0xc3, 0xfb, 0x2c, 0xd3, 0xca, 0xcf, 0xe4, 0x0a, 0xd5, 0xc5, 0xc8, 0xfd, 0x2c, ...new TextEncoder().encode('zs@example.org')]);
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...'姓名\t邮箱\n张三\tzs@example.org'].flatMap((ch) => [ch.charCodeAt(0) & 255, ch.charCodeAt(0) >> 8])]);
    for (const bytes of [utf8, new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]), gbk, utf16, gbk.buffer]) {
      equal(peopleFromTable(decodeText(bytes)), [{ name: '张三', email: 'zs@example.org', affiliation: '', note: '' }]);
    }
  });

  test('口令加密：文件头和密文绑在一起，改了哪一处都打不开', async () => {
    const { sealWith, openWith, isSealed } = await import('../src/core/sealed.js');
    const file = await sealWith('a long passphrase', 'accounts', { hello: '密码' }, { iterations: 100000 });
    equal([isSealed(file, 'accounts'), isSealed(file, 'other'), isSealed({ app: 'litchi' }, 'accounts'), JSON.stringify(file).includes('密码')], [true, false, false, false]);
    equal(await openWith('a long passphrase', 'accounts', file), { hello: '密码' });
    await throws(() => openWith('another passphrase', 'accounts', file));
    await throws(() => openWith('a long passphrase', 'accounts', { ...file, kdf: { ...file.kdf, iterations: 100001 } }));
    await throws(() => openWith('a long passphrase', 'accounts', { ...file, kdf: { ...file.kdf, iterations: 5 } }));
    await throws(() => sealWith('short', 'accounts', {}));
    const again = await sealWith('a long passphrase', 'accounts', { hello: '密码' }, { iterations: 100000 });
    ok(again.data !== file.data && again.kdf.salt !== file.kdf.salt, '每次的盐和密文都不一样');
  });
});
