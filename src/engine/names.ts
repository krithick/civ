/** Invented languages. Daughter languages shift sounds, so place names show their ancestry. */
import { hash } from './dmath.ts';

export interface Lang { id: number; name: string; parent: number; root: number; shifts: [string, string][] }
const C1 = ['k', 't', 'p', 'm', 'n', 's', 'l', 'r', 'v', 'h', 'd', 'b', 'g', 'y', 'z', 'm', 'n', 'l', 'r', 't', 'sh', 'th', 'ch', 'kh', 'j', 'f', 'tr', 'br'];
const VW = ['a', 'e', 'i', 'o', 'u', 'a', 'i', 'o', 'ai', 'au', 'ei', 'ia', 'uo', 'ea', 'u', 'e'];
const C2 = ['n', 'r', 'l', 's', 'm', 'k', 't', 'sh', 'th', 'nd', 'rn', 'x', 'v', '', '', '', '', ''];
const PLACE = ['', '', 'a', 'ur', 'im', 'os', 'en', 'esh', 'ara', 'ium', 'ol', 'eth', 'ava', 'ir', 'un', 'ea'];
const SHIFT: [string, string][] = [['p', 'f'], ['t', 'd'], ['k', 'kh'], ['s', 'h'], ['v', 'b'], ['g', 'j'], ['a', 'o'], ['u', 'o'], ['i', 'e'], ['r', 'l'], ['d', 'z'], ['th', 't'], ['ch', 'sh'], ['ai', 'e'], ['au', 'o'], ['b', 'p'], ['e', 'i'], ['kh', 'h']];

function word(root: number, salt: number, syl: number): string {
  const pick = (a: string[], k: number, set: number, off: number) => a[hash(root, off, hash(root, salt, k, off) % set) % a.length];
  let w = '';
  for (let i = 0; i < syl; i++) {
    if (i > 0 || hash(root, salt, 91) % 4) w += pick(C1, i, 9, 1);
    w += pick(VW, i, 4, 2);
    if (i === syl - 1 || hash(root, salt, i, 92) % 3 === 0) w += pick(C2, i, 5, 3);
  }
  return w;
}
const tidy = (w: string) => {
  w = w.replace(/(.)\1\1+/g, '$1$1').replace(/([aeiou]{2})[aeiou]+/g, '$1').replace(/^(nd|rn|x)/, 'n').replace(/([^aeiou]{3})[^aeiou]+/g, '$1');
  return w[0].toUpperCase() + w.slice(1);
};
const shift = (l: Lang, w: string) => { for (const [a, b] of l.shifts) w = w.split(a).join(b); return w; };

export function makeLang(seed: number, id: number, parent?: Lang): Lang {
  if (!parent) {
    const l: Lang = { id, name: '', parent: -1, root: hash(seed, 501, id), shifts: [] };
    l.name = readable(k => tidy(word(l.root, k, 2)), 1, 4, 8); return l;
  }
  const s = SHIFT[hash(seed, 502, id) % SHIFT.length], s2 = SHIFT[hash(seed, 503, id) % SHIFT.length];
  const l: Lang = { id, name: '', parent: parent.id, root: parent.root, shifts: [...parent.shifts, s, s2].slice(-6) };
  l.name = readable(k => tidy(shift(l, word(l.root, k, 2))), 1000 + id, 4, 8); return l;
}
/** Retry with nearby salts until a word is easy to read. */
function readable(make: (salt: number) => string, salt: number, lo: number, hi: number): string {
  let w = '';
  for (let k = 0; k < 12; k++) {
    w = make(k ? hash(salt, 40, k) : salt);
    if (w.length >= lo && w.length <= hi && !/[^aeiou]{4}|(.{2,3})\1/i.test(w)) break;
  }
  return w;
}
export const placeName = (l: Lang, salt: number): string => readable(k => rawPlace(l, k), salt, 4, 9);
function rawPlace(l: Lang, salt: number): string {
  const h = hash(l.root, salt, 7), suf = PLACE[hash(l.root, 8, h % 5) % PLACE.length];
  let w = word(l.root, salt, 1 + (h >>> 4) % 2 + (suf ? 0 : 1));
  if (suf && /[aeiou]$/.test(w) && /^[aeiou]/.test(suf)) w = w.replace(/[aeiou]+$/, '');
  return tidy(shift(l, w + suf));
}
export const personName = (l: Lang, salt: number): string => readable(k => tidy(shift(l, word(l.root, hash(k, 21), 1 + hash(l.root, k, 22) % 2))), salt, 3, 8);
export const houseName = (l: Lang, salt: number): string => readable(k => tidy(shift(l, word(l.root, hash(k, 31), 2))), salt, 4, 8);

/** "Tarim" -> "Tarimi", "Volea" -> "Volean". Used for peoples and languages. */
export function demonym(name: string): string {
  if (/a$/.test(name)) return name + 'n';
  if (/[eo]$/.test(name)) return name + 'an';
  if (/[iu]$/.test(name)) return name + 'te';
  if (/(s|sh|x|z)$/.test(name)) return name + 'ian';
  return name + (name.length % 2 ? 'i' : 'ese');
}
export const roman = (n: number): string => {
  const r: [number, string][] = [[40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = '';
  for (const [v, t] of r) while (n >= v) { s += t; n -= v; } return s;
};
