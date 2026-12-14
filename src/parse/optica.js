// Optica Publishing Group（原 OSA）的投稿系统 Prism：prism.optica.org。
//   作者页  /Author    「My Manuscripts」下面有两个标签页，各一张表：
//       Corresponding Author | Co-author
//       表头  Start Date | Manuscript ID | Title | Journal | Process | Action Required
//       稿件号是六位左右的数字（如 622585），稿件号和标题都链到 /Author/ViewManuscript/<稿件号>
//       两张表都在页面里（jQuery UI 的标签页，#tabs-1、#tabs-2），不用另外请求
//   没登录时任何页面都会被转到 /Account/Login（一个含密码框的表单）
// 按表头文字找列，不按第几列；一张表属于哪个标签页，看哪个标签的链接指向包着它的那一块。

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const COLUMNS = {
  id: /manuscript\s*(id|number|no\b)/i,
  title: /^title/i,
  journal: /^journal/i,
  process: /^(process|status|stage)/i,
  action: /action/i,
  started: /date/i,
};
const MS_ID = /\b\d{4,9}\b/;
/** 标签页的名字。导航栏里也有一个叫 Author 的链接，不算。 */
const TAB_LABEL = /co-?\s?author|corresponding/i;

/** 包着这张表的标签页叫什么（如 "Co-author"）；不在标签页里返回 ''。 */
function tabLabelOf(table, doc) {
  for (let node = table.parentElement; node; node = node.parentElement) {
    const id = node.getAttribute('id');
    if (!id) continue;
    const tab = [...doc.querySelectorAll('a[href], [data-target], [data-bs-target], [aria-controls]')].find(
      (el) => [el.getAttribute('href'), el.getAttribute('data-target'), el.getAttribute('data-bs-target')].includes(`#${id}`) || el.getAttribute('aria-controls') === id,
    );
    if (tab) return clean(tab.textContent);
  }
  return '';
}

/**
 * @returns {{
 *   hasLogin: boolean, tables: number, idsInTables: number,
 *   rows: {msId: string, title: string, journal: string, process: string, action: string, started: string, url: string, tab: string}[],
 *   tabs: {label: string, href: string}[],
 * }}
 *   tabs：页面上像标签页的链接，href 是站内路径或 #锚点。内容要另外请求的标签页（href 不是 # 开头）由适配器去读。
 */
export function opticaPage(doc, url) {
  const origin = new URL(url).origin;
  const sameSite = (href) => {
    try {
      const target = new URL(href, url);
      return target.origin === origin && /^https?:$/.test(target.protocol) ? target : null;
    } catch {
      return null;
    }
  };

  const rows = [];
  const seen = new Set();
  let tables = 0;
  let idsInTables = 0;
  for (const table of doc.querySelectorAll('table')) {
    const heads = [...((table.querySelector('thead tr') || table.querySelector('tr'))?.children || [])].map((th) => clean(th.textContent));
    const column = {};
    for (const [name, pattern] of Object.entries(COLUMNS)) column[name] = heads.findIndex((h, i) => pattern.test(h) && !Object.values(column).includes(i));
    if (column.id < 0 || column.process < 0) continue;
    tables++;
    const tab = tabLabelOf(table, doc);

    for (const tr of table.querySelectorAll('tbody tr')) {
      const cells = [...tr.children];
      if (cells.some((cell) => cell.tagName.toUpperCase() === 'TH')) continue;
      const text = (name) => (column[name] >= 0 ? clean(cells[column[name]]?.textContent) : '');
      const msId = MS_ID.exec(text('id'))?.[0];
      if (!msId) continue;
      idsInTables++;
      if (seen.has(msId)) continue;
      seen.add(msId);
      // 稿件号那一格的链接优先，其次是这一行里别的站内链接
      const anchors = [...(cells[column.id]?.querySelectorAll('a[href]') || []), ...tr.querySelectorAll('a[href]')];
      const link = anchors
        .map((a) => a.getAttribute('href'))
        .filter((href) => href && !href.startsWith('#'))
        .map(sameSite)
        .find((target) => target && target.pathname !== '/');
      rows.push({ msId, title: text('title'), journal: text('journal'), process: text('process'), action: text('action'), started: text('started'), url: link ? link.href : '', tab });
    }
  }

  const tabs = [];
  for (const a of doc.querySelectorAll('ul li > a[href]')) {
    const label = clean(a.textContent);
    const href = a.getAttribute('href');
    if (!TAB_LABEL.test(label) || label.length > 40) continue;
    if (href.startsWith('#')) tabs.push({ label, href });
    else if (sameSite(href)) tabs.push({ label, href: sameSite(href).href });
  }

  return { hasLogin: !!doc.querySelector('form input[type=password]'), tables, idsInTables, rows, tabs };
}
