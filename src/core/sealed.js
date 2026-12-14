// 用口令加密的文件：导出保存的账号、换一台电脑再导入时用。
// 保险箱自己的密钥是浏览器生成的，取不出来，带不走；要搬家只能换一把你自己记得住的钥匙。
// 口令经 PBKDF2-SHA256 反复算 60 万次变成密钥（猜一次口令就要算这么多次），再用 AES-GCM 加密。
// 口令不对、文件被改过，解密都会失败：两种情况分不开，提示里一起说。

const ITERATIONS = 600000;
const MIN_ITERATIONS = 100000;
const MAX_ITERATIONS = 5000000; // 别人给的文件写多少次就算多少次，得有个上限，免得一个文件把浏览器卡死
export const MIN_PASSPHRASE = 8;

const toBase64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFrom(passphrase, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** 文件头：写明是什么、怎么加密的。它和密文绑在一起，改了头解密也会失败。 */
const header = (kind, salt, iterations) => ({ app: 'litchi', kind, v: 1, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt } });
const bound = (head) => new TextEncoder().encode(JSON.stringify([head.app, head.kind, head.v, head.kdf.name, head.kdf.hash, head.kdf.iterations, head.kdf.salt]));

/** @returns {Promise<object>} 可以直接存成 JSON 文件的对象 */
export async function sealWith(passphrase, kind, content, { iterations = ITERATIONS } = {}) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new Error(`口令至少要 ${MIN_PASSPHRASE} 个字符`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const head = header(kind, toBase64(salt), iterations);
  const key = await keyFrom(passphrase, salt, iterations);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bound(head) }, key, new TextEncoder().encode(JSON.stringify(content)));
  return { ...head, iv: toBase64(iv), data: toBase64(data) };
}

/** 是不是 sealWith 写出来的那种文件（只看样子，不解密）。 */
export const isSealed = (file, kind) =>
  !!file && file.app === 'litchi' && file.kind === kind && file.v === 1 && file.kdf?.name === 'PBKDF2' && file.kdf.hash === 'SHA-256' && typeof file.kdf.salt === 'string' && typeof file.iv === 'string' && typeof file.data === 'string';

export async function openWith(passphrase, kind, file) {
  if (!isSealed(file, kind)) throw new Error('这不是 Litchi 导出的账号文件');
  const iterations = file.kdf.iterations;
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new Error('这不是 Litchi 导出的账号文件');
  try {
    const key = await keyFrom(String(passphrase ?? ''), fromBase64(file.kdf.salt), iterations);
    const head = header(kind, file.kdf.salt, iterations);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(file.iv), additionalData: bound(head) }, key, fromBase64(file.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('打不开：口令不对，或者文件被改过');
  }
}
