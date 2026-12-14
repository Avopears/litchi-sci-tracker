// 一个很小的测试工具：在浏览器里打开 test/index.html 就跑（不需要 Node）。

const suites = [];
let current = null;

export function suite(name, define) {
  current = { name, tests: [] };
  suites.push(current);
  define();
  current = null;
}

export function test(name, fn) {
  current.tests.push({ name, fn });
}

const show = (value) => {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

export function equal(actual, expected, note = '') {
  const a = show(actual);
  const b = show(expected);
  if (a !== b) throw new Error(`${note ? `${note}: ` : ''}得到 ${a}，应为 ${b}`);
}

export function ok(value, note = '应为真') {
  if (!value) throw new Error(note);
}

export async function throws(fn, kind) {
  try {
    await fn();
  } catch (e) {
    if (kind && e?.kind !== kind) throw new Error(`抛出的是 ${e?.kind || e}，应为 ${kind}`);
    return e;
  }
  throw new Error(`应该抛出 ${kind || '错误'}，却没有`);
}

export async function runAll() {
  const results = [];
  for (const s of suites) {
    for (const t of s.tests) {
      // 卡住时看这个就知道停在哪一个测试上
      globalThis.testProgress = `${s.name} / ${t.name}`;
      try {
        await t.fn();
        results.push({ suite: s.name, name: t.name, pass: true });
      } catch (e) {
        results.push({ suite: s.name, name: t.name, pass: false, error: e?.message || String(e) });
      }
    }
  }
  return results;
}

/** HTML 文本 → Document（和扩展里 offscreen 文档做的一样）。 */
export const html = (text) => new DOMParser().parseFromString(text, 'text/html');
