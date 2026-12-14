// AIP Publishing 的投稿系统 Peer X-Press（每本期刊一个网站，如 jap.peerx-press.org）。
// 所有页面都是 /cgi-bin/main.plex?form_type=…：首页列出稿件链接（view_ms），稿件详情页是「名称 | 值」的表格。

import { baseOf } from './forms.js';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// 稿件文件夹（如「Live Manuscripts」）：链接文字里有 Manuscripts。带着登录去请求的链接必须只是「看」，
// 所以名字像操作的一律不碰。
const FOLDER_TEXT = /\bmanuscripts\b/i;
const NOT_FOLDER_TEXT = /submit|instruction|how to|prepar|guideline|new manuscript/i;
const ACTION_LIKE = /submit|delete|remove|withdraw|logout|upload|transfer|approve|send|pay|regist|passwd|password|profile|continue|consent|contact|new_|mod_|edit/i;

/** 详情页里的「名称 → 值」。 */
function tableFields(doc) {
  const fields = new Map();
  for (const th of doc.querySelectorAll('th')) {
    const cell = th.nextElementSibling;
    if (!cell || cell.tagName.toUpperCase() !== 'TD') continue;
    const name = clean(th.textContent).replace(/\s*:$/, '').toLowerCase();
    if (name && !fields.has(name)) fields.set(name, clean(cell.textContent));
  }
  return fields;
}

/** 值后面跟着的附注（「Days in Folder: 3」之类）不算状态的一部分。 */
const withoutNotes = (value) => clean(String(value || '').replace(/\bdays?\b[^:]{0,30}:.*$/i, ''));

/**
 * @returns {{
 *   signedIn: boolean, hasLogin: boolean, journal: string,
 *   manuscripts: {msId: string, url: string}[], folders: string[], kinds: string[],
 *   detail: null | {ref: string, title: string, journal: string, status: string, submitted: string, revision: string, draft: boolean}
 * }}
 */
export function aipPage(doc, url) {
  const origin = new URL(url).origin;
  const base = baseOf(doc, url);
  const links = [];
  for (const a of doc.querySelectorAll('a[href]')) {
    let target;
    try {
      target = new URL(a.getAttribute('href'), base);
    } catch {
      continue;
    }
    if (target.origin !== origin || !/\/cgi-bin\/main\.plex$/.test(target.pathname)) continue;
    links.push({
      kind: target.searchParams.get('form_type') || '',
      msId: target.searchParams.get('ms_id'),
      rev: Number(target.searchParams.get('ms_rev_no')) || 0,
      text: clean(a.textContent),
      href: target.href,
    });
  }

  // 同一篇稿件的各个修改稿共用一个 ms_id：只留修改号最大的那个链接
  const latest = new Map();
  for (const link of links) {
    if (link.kind !== 'view_ms' || !link.msId) continue;
    const kept = latest.get(link.msId);
    if (!kept || link.rev > kept.rev) latest.set(link.msId, link);
  }
  const manuscripts = [...latest.values()].map((link) => ({ msId: link.msId, url: link.href }));

  const folders = [
    ...new Set(
      links
        .filter((l) => l.kind && !l.msId && FOLDER_TEXT.test(l.text) && !NOT_FOLDER_TEXT.test(l.text) && !ACTION_LIKE.test(l.kind))
        .map((l) => l.href),
    ),
  ];

  const fields = tableFields(doc);
  const status = withoutNotes(fields.get('current stage'));
  return {
    signedIn: links.some((l) => l.kind === 'logout'),
    hasLogin: !!doc.querySelector('input[type=password]'),
    journal: clean(doc.title),
    manuscripts,
    folders,
    // 页面上出现过哪些链接类型：只是名字，用来在诊断里看清网站结构
    kinds: [...new Set(links.map((l) => l.kind).filter(Boolean))].slice(0, 40),
    detail: status
      ? {
          ref: fields.get('manuscript #') || fields.get('manuscript number') || '',
          title: fields.get('title') || '',
          journal: fields.get('journal') || '',
          status,
          submitted: withoutNotes(fields.get('submission date')),
          revision: fields.get('current revision #') || '',
          // 还没投出去的草稿，详情页上有「继续投稿」的链接
          draft: links.some((l) => /continue/i.test(l.kind)),
        }
      : null,
  };
}
