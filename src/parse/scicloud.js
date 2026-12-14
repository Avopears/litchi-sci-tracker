// SciCloud（www.scicloudcenter.com，SciEngine 的投稿系统）的作者页面。每本期刊在自己的路径下：/<期刊代号>/…
// 对着真实页面写的（2026-12，共同作者的稿件页 /LPE/author/coAuthored）：
//   左边菜单 ul.left-menu：每项是 /<代号>/author/<队列> 的链接，里面的 span.label-badge 是篇数
//   稿件表：表头 Status | Manuscript ID | Manuscript Title | Created | Submitted
//     状态一格有两行：<p>ED: <span>Not Assigned</span></p>（谁在处理）和 <p><i class="icon"></i> Awaiting …</p>（状态）
//     标题一格：第一个链接是标题，后面还有 View Submission、Submitter : …、Cover Letter
//     稿件号和标题的链接都是 javascript:，没有能直接打开的网址
//     表的最后一行是页码（只有一格，写着 1-1）
//   没登录：转到 /<代号>/login/index，表单 #loginForm 提交到 /<代号>/webAuth（name、password、locale）
// 中文界面的表头没见过，下面的中文写法是猜的。

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const COLUMNS = {
  status: /^(status|状态)/i,
  id: /manuscript\s*(id|number|no\b)|稿件(编号|号)/i,
  title: /title|标题|题目/i,
  created: /^created|创建/i,
  submitted: /^submitted|投稿|提交/i,
};
/** 状态一格里说「谁在处理」的那一行，如 "ED: Not Assigned"。 */
const HANDLER = /^[A-Z]{2,4}\s*[:：]/;

/**
 * @returns {{
 *   hasLogin: boolean, signedIn: boolean, tables: number,
 *   queues: {label: string, count: number|null, url: string}[],
 *   rows: {ref: string, title: string, status: string, handler: string, created: string, submitted: string, hasSubmitted: boolean}[],
 * }}
 *   queues：左边菜单里的稿件队列。count 是菜单上标的篇数，没标时是 null。
 */
export function scicloudPage(doc, url) {
  const at = new URL(url);
  const code = at.pathname.split('/')[1] || '';

  const queues = [];
  for (const a of doc.querySelectorAll('ul.left-menu a[href]')) {
    let target;
    try {
      target = new URL(a.getAttribute('href'), url);
    } catch {
      continue;
    }
    if (target.origin !== at.origin || !target.pathname.startsWith(`/${code}/author/`)) continue;
    const badge = a.querySelector('.label-badge, .badge');
    const count = badge && /^\d+$/.test(clean(badge.textContent)) ? Number(clean(badge.textContent)) : null;
    queues.push({ label: clean(a.textContent).replace(/^\d+\s*/, ''), count, url: target.origin + target.pathname });
  }

  const rows = [];
  let tables = 0;
  for (const table of doc.querySelectorAll('table')) {
    const heads = [...((table.querySelector('thead tr') || table.querySelector('tr'))?.children || [])].map((th) => clean(th.textContent));
    const column = {};
    for (const [name, pattern] of Object.entries(COLUMNS)) column[name] = heads.findIndex((h, i) => pattern.test(h) && !Object.values(column).includes(i));
    if (column.id < 0 || column.status < 0) continue;
    tables++;
    for (const tr of table.querySelectorAll('tbody tr')) {
      const cells = [...tr.children];
      if (cells.length < heads.length) continue; // 页码那一行
      const cell = (name) => (column[name] >= 0 ? cells[column[name]] : null);
      const text = (name) => clean(cell(name)?.textContent);
      const ref = clean(cell('id').querySelector('a')?.textContent) || text('id');
      if (!/\d/.test(ref)) continue;
      const lines = [...cell('status').querySelectorAll('p')].map((p) => clean(p.textContent)).filter(Boolean);
      rows.push({
        ref,
        title: clean(cell('title')?.querySelector('a')?.textContent) || text('title'),
        status: lines.length ? lines.filter((line) => !HANDLER.test(line)).pop() || '' : text('status'),
        handler: lines.find((line) => HANDLER.test(line)) || '',
        created: text('created'),
        submitted: text('submitted'),
        hasSubmitted: column.submitted >= 0,
      });
    }
  }

  return { hasLogin: !!doc.querySelector('form input[type=password]'), signedIn: !!doc.querySelector('a[href$="/logout"]'), tables, queues, rows };
}
