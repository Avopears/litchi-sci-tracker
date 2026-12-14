// 把各网站五花八门的状态文字归到统一的阶段。
// 适配器知道确切阶段时直接给（例如 MDPI 的「已发表」列表），文字只是兜底。

export const STAGES = {
  submitted: { label: '已投稿', order: 1 },
  editor: { label: '编辑处理', order: 2 },
  review: { label: '审稿中', order: 3 },
  decision: { label: '待决定', order: 4 },
  revision: { label: '需修改', order: 5 },
  accepted: { label: '已接收', order: 6 },
  production: { label: '出版中', order: 7 },
  published: { label: '已发表', order: 8 },
  rejected: { label: '拒稿', order: 9 },
  withdrawn: { label: '已撤稿', order: 10 },
  unknown: { label: '其他', order: 11 },
};

/** 到了这些阶段就不会再变，不算进行中。 */
export const FINAL = new Set(['published', 'rejected', 'withdrawn']);

// 按顺序匹配，先命中的算数。顺序本身就是规则：否定句在肯定句前，具体的在笼统的前。
const RULES = [
  ['withdrawn', /withdr[ae]w/],
  // 审稿人接受或拒绝的是审稿邀请，不是稿件
  ['review', /(reviewer|referee)s?\b.{0,30}\b(accept|agree|declin|invit|assign|contact|select|secur)|(accept|agree|declin)\w*\s+(to review|the invitation)|potential reviewers?/],
  // 修改稿已经交回去了：球在编辑那边
  ['editor', /revis\w*\s+(version|manuscript|paper|submission)?\s*(received|submitted)|revision (received|submitted)/],
  ['revision', /reject\w*\s*(and|&|\/|,)?\s*(re-?submi|revis)|resubmi(t|ssion) (invited|encouraged|allowed)/],
  ['rejected', /not (been )?accept|unaccept/],
  ['revision', /revis(e|ion)|sent back to author|returned to author|author (action|query)/],
  ['decision', /decision|reviews? (complete|received)|reports? received|recommendation/],
  ['published', /\bpublished\b|website online|available online|online first/],
  ['production', /proof|production|typeset|copy-?edit|english edit|layout|paginat|in press|licen[sc]e|for publication|pending publication|payment|invoice|\bapc\b/],
  ['accepted', /accept/],
  ['rejected', /reject|declin/],
  ['editor', /editor|editorial|\beic\b|assign|under consideration|pre-?check|quality (check|control)|\bqc\b|technical check|initial (check|assessment|review)|screening|triage/],
  ['review', /review|referee|evaluation/],
  ['submitted', /submit|received|new manuscript|pending|in progress/],
];

/** 状态文字 → 阶段；认不出返回 'unknown'。 */
export function classify(statusText) {
  const text = String(statusText || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text) return 'unknown';
  for (const [stage, pattern] of RULES) if (pattern.test(text)) return stage;
  return 'unknown';
}

/**
 * 一条查询结果的阶段：适配器给了 stage 就用它；否则看文字；文字认不出时用 stageHint。
 * @param {{statusText?: string, stage?: string, stageHint?: string}} found
 */
export function resolveStage(found) {
  if (found.stage && STAGES[found.stage]) return found.stage;
  const fromText = classify(found.statusText);
  return fromText === 'unknown' && STAGES[found.stageHint] ? found.stageHint : fromText;
}
