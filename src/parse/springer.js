// Springer Nature 的投稿系统（submission.springernature.com：Nature 系列、Scientific Reports、BMC 等）。
//   /your-submissions                稿件列表，服务器直接生成；没有稿件时写着 No records found
//   /submission-details/<编号>       一篇稿件：「Current status」下面是一句状态，旁边有 Last update: 01 December 2026；
//                                    「Progress so far」列出走过的步骤（当前一步带 aria-current）；
//                                    「Your submission」下面是 Title、Type、Journal
//   没登录时转到 idp…springernature.com 的登录页
// ⚠ 上面的结构来自公开资料，没有用真实账号看过。所以全部按文字去找，找不到就留空，不去别处猜。

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const DETAIL = /^\/submission-details\/([0-9a-f][0-9a-f-]{7,})\/?$/i;
// 整段文字正好是小节标题才算：状态那句话本身可能以 "Your submission has been…" 开头
const SECTION = /^(current status|progress so far|your submission|need help)[:?]?$/i;

/**
 * @returns {{
 *   login: boolean, empty: boolean, hasNext: boolean,
 *   details: {id: string, url: string}[],
 *   detail: {status: string, step: string, title: string, type: string, journal: string, updated: string}|null,
 * }}
 */
export function springerPage(doc, url) {
  const at = new URL(url);
  const details = [];
  const seen = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    let target;
    try {
      target = new URL(a.getAttribute('href'), url);
    } catch {
      continue;
    }
    const id = target.origin === at.origin ? DETAIL.exec(target.pathname)?.[1].toLowerCase() : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    details.push({ id, url: `${target.origin}/submission-details/${id}` });
  }

  // 按文档里的先后顺序排好的全部元素；没有子元素的叫「叶子」，页面上的一小段字
  const all = [...(doc.body?.querySelectorAll('*') || [])];
  const isLeaf = (el) => !el.children.length && !!clean(el.textContent);
  const indexOfLeaf = (pattern, from = 0) => all.findIndex((el, i) => i >= from && isLeaf(el) && pattern.test(clean(el.textContent)));
  /** start 之后、下一节标题之前的叶子。 */
  const leavesAfter = (start) => {
    const out = [];
    for (let i = start + 1; i < all.length; i++) {
      if (!isLeaf(all[i])) continue;
      if (SECTION.test(clean(all[i].textContent))) break;
      out.push(all[i]);
    }
    return out;
  };

  const statusAt = indexOfLeaf(/^current status:?$/i);
  const status = statusAt < 0 ? '' : clean(leavesAfter(statusAt).find((el) => !/^last update/i.test(clean(el.textContent)))?.textContent);

  const progressAt = indexOfLeaf(/^progress so far:?$/i);
  const steps = progressAt < 0 ? [] : leavesAfter(progressAt);
  const current = steps.find((el) => el.closest('[aria-current]:not([aria-current="false"])'));
  const step = clean((current || steps[steps.length - 1])?.textContent);

  const fieldsAt = indexOfLeaf(/^your submission:?$/i);
  const fields = fieldsAt < 0 ? [] : leavesAfter(fieldsAt);
  const field = (name) => {
    const label = fields.findIndex((el) => new RegExp(`^${name}:?$`, 'i').test(clean(el.textContent)));
    return label < 0 ? '' : clean(fields[label + 1]?.textContent);
  };

  const bodyText = clean(doc.body?.textContent);
  const onDetail = DETAIL.test(at.pathname);
  return {
    login: /^idp[\w-]*\.springernature\.com$/i.test(at.hostname) || !!doc.querySelector('form input[type=password]'),
    empty: !details.length && /no records found/i.test(bodyText),
    hasNext: !!doc.querySelector('a[rel~=next], [aria-label*="next page" i]'),
    details: onDetail ? [] : details,
    detail: onDetail ? { status, step, title: field('title'), type: field('type'), journal: field('journal'), updated: /last update:?\s*(\d{1,2} [A-Za-z]+ \d{4})/i.exec(bodyText)?.[1] || '' } : null,
  };
}
