// 零散的小工具：等待、文本清理、日期解析。

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** 接口字段里偶尔带 HTML 标签和转义符（<i>、&amp;）：变成纯文字。 */
export const plain = (s) =>
  clean(
    String(s ?? '')
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
        if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
        const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
      }),
  );

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (name) => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase());
const localDay = (y, m, d) => {
  const t = new Date(y, m, d);
  return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d ? t.getTime() : null;
};

/**
 * 各网站的日期写法 → 毫秒时间戳，认不出返回 null。
 * 支持：时间戳（秒或毫秒）、2026-03-05、03-Mar-2026、3 March 2026、March 5, 2026、ISO 8601。
 */
export function parseDate(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? (value < 1e12 ? value * 1000 : value) : null;
  const s = clean(value);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return localDay(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?[\s,-]+(\d{4})\b/.exec(s);
  if (m && monthIndex(m[2]) >= 0) return localDay(+m[3], monthIndex(m[2]), +m[1]);
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s);
  if (m && monthIndex(m[1]) >= 0) return localDay(+m[3], monthIndex(m[1]), +m[2]);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/** 去掉值为 undefined、null、空字符串的字段（合并记录时不让空值盖掉已有的值）。 */
export const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''));
