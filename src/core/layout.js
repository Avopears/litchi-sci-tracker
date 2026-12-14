// 设置页上平台卡片的排法：两列，每列一串平台 id。
// 没排过（null）时自动排：每张卡片放进当前较矮的一列。你拖过之后，拖到哪就停在哪。
// 这里只有计算，不碰页面，方便测试。

const MAX_IDS = 200;

/** 存下来的排法可能来自备份文件或旧版本：只留认得的形状，不成样子就当没排过。 */
export function cleanLayout(value) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Array.isArray)) return null;
  const seen = new Set();
  const columns = value.map((ids) =>
    ids.filter((id) => {
      if (typeof id !== 'string' || !id || id.length > 120 || seen.has(id) || seen.size >= MAX_IDS) return false;
      seen.add(id);
      return true;
    }),
  );
  return seen.size ? columns : null;
}

/**
 * 现在要显示的卡片各放哪一列。
 * cards：[{ id, weight }]，按默认顺序；weight 是卡片大概有多高。
 * 排过的照你排的来；没排过的（新加的平台、刚有稿件的平台）接在当前较矮的那一列后面。
 */
export function arrange(cards, saved) {
  const weight = new Map(cards.map((card) => [card.id, card.weight || 0]));
  const columns = (cleanLayout(saved) || [[], []]).map((ids) => ids.filter((id) => weight.has(id)));
  const placed = new Set(columns.flat());
  const heights = columns.map((ids) => ids.reduce((sum, id) => sum + weight.get(id), 0));
  for (const { id } of cards) {
    if (placed.has(id)) continue;
    const side = heights[1] < heights[0] ? 1 : 0;
    columns[side].push(id);
    heights[side] += weight.get(id);
  }
  return columns;
}

/**
 * 把一张卡片挪到第 side 列、看得见的卡片里的第 index 个，返回要存下来的排法。
 * shown 是 arrange 给出的、现在页面上的排法。
 * 第一次拖的时候把眼前的排法整个记下来，其它卡片才不会跟着数据变化换位置；
 * 眼下没显示的平台（没有进行中稿件、被筛选掉的）留在原来记的位置，回来时还在老地方。
 */
export function place(saved, shown, id, side, index) {
  const layout = cleanLayout(saved) || [[], []];
  const known = new Set(layout.flat());
  const full = layout.map((ids, i) => [...ids, ...shown[i].filter((other) => !known.has(other))].filter((other) => other !== id));
  const visible = shown[side].filter((other) => other !== id);
  const next = visible[Math.max(0, index)];
  const at = next !== undefined ? full[side].indexOf(next) : visible.length ? full[side].indexOf(visible.at(-1)) + 1 : full[side].length;
  full[side].splice(at, 0, id);
  return full;
}

/** 用方向键挪卡片：上下在本列里换位置，左右换到另一列的差不多同一高度。返回 { side, index }，挪不动时返回 null。 */
export function nudge(shown, id, key) {
  const side = shown.findIndex((ids) => ids.includes(id));
  if (side < 0) return null;
  const index = shown[side].indexOf(id);
  if (key === 'ArrowUp') return index > 0 ? { side, index: index - 1 } : null;
  if (key === 'ArrowDown') return index < shown[side].length - 1 ? { side, index: index + 1 } : null;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const other = key === 'ArrowLeft' ? 0 : 1;
    return other === side ? null : { side: other, index: Math.min(index, shown[other].length) };
  }
  return null;
}
