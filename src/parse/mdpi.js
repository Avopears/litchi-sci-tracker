// MDPI 投稿系统里服务器渲染的稿件表。两个页面用同一种表：
//   Author Dashboard   /user/myprofile               「Papers in progress」：所有进行中的稿件，自己投的和共同作者的都在
//       表头  Manuscript-ID | Title | Section/Special Issue/… | Status | Submission Date
//   Co-Authored        /user/manuscripts/co-authored  你是共同作者、不是投稿人的稿件（不在「我的稿件」接口里）
//       表头  Manuscript-ID | Journal | Section / Special Issue | Title | Status | Submission Date | …
//       这一页的标题超过 60 个字符会被截短，后面接 " ..."，页面上没有别处放完整的
// 每行里有稿件号（如 electronics-1234567）和指向 /user/manuscripts/review_info/<编号> 的链接。
// 按表头文字找列，不按第几列：两个页面的列不一样，网站调整顺序时也不至于读错。

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const COLUMNS = {
  id: /manuscript.?id/i,
  journal: /^journal/i,
  section: /section|special issue/i,
  title: /^title/i,
  status: /^status/i,
  submitted: /submission date|submitted/i,
};
const MS_ID = /[a-z][a-z0-9]*-\d{3,}/i;

/**
 * 页面上所有稿件表里的行。
 * @returns {{recognised: boolean, rows: {msId: string, journal: string, section: string, title: string, status: string, submitted: string, url: string}[], idsOnPage: number, more: boolean}}
 *   recognised：找到了稿件表，或者页面上确实一个稿件号也没有。
 *   idsOnPage：稿件表里（没找到表时是整个页面上）出现的稿件号个数，用来发现漏读。
 */
export function mdpiTables(doc, url) {
  const origin = new URL(url).origin;
  const countIds = (text) => new Set((clean(text).match(new RegExp(MS_ID.source, 'gi')) || []).map((id) => id.toLowerCase())).size;
  const more = !!doc.querySelector('.pagination a[href], a[rel=next]');
  const rows = [];
  const seen = new Set();
  let tables = 0;
  let tableText = '';

  for (const table of doc.querySelectorAll('table')) {
    const heads = [...((table.querySelector('thead tr') || table.querySelector('tr'))?.children || [])].map((th) => clean(th.textContent));
    const column = Object.fromEntries(Object.entries(COLUMNS).map(([name, pattern]) => [name, heads.findIndex((h) => pattern.test(h))]));
    if (column.id < 0 || column.status < 0) continue;
    tables++;
    tableText += ` ${table.querySelector('tbody')?.textContent || ''}`;

    for (const tr of table.querySelectorAll('tbody tr')) {
      const cells = [...tr.children];
      const text = (name) => (column[name] >= 0 ? clean(cells[column[name]]?.textContent) : '');
      const msId = MS_ID.exec(text('id'))?.[0];
      if (!msId || seen.has(msId)) continue;
      seen.add(msId);
      let link = '';
      for (const a of tr.querySelectorAll('a[href]')) {
        try {
          const target = new URL(a.getAttribute('href'), url);
          if (target.origin === origin && /\/review_info\//.test(target.pathname)) {
            link = target.href;
            break;
          }
        } catch {
          // 不是网址，跳过
        }
      }
      rows.push({ msId, journal: text('journal'), section: text('section'), title: text('title'), status: text('status'), submitted: text('submitted'), url: link });
    }
  }
  const idsOnPage = countIds(tables ? tableText : doc.body?.textContent);
  return { recognised: tables > 0 || idsOnPage === 0, rows, idsOnPage, more };
}
