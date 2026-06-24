// license.js — offline, self-validating Pro keys. No server, no account.
//
// A key looks like SUNSIGHT-XXXX-XXXX-YYYY where the first two payload blocks are
// random Crockford base32 and the final block is an FNV-1a checksum of the
// prefix + payload. Any key minted by the same function validates locally, so
// the app can gate Pro features fully offline.
//
// Crockford gotcha: the prefix "SUNSIGHT" contains an I, which normalizes to 1
// (and O->0, L->1) under Crockford rules. We compare normalized-to-normalized
// and accept the common O/0 and I/L/1 typo confusions when a buyer types a key.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32 (no I L O U)
const PREFIX = 'SUNSIGHT';

// Normalize: uppercase, strip hyphens/spaces, map ambiguous chars.
export function normalize(s) {
  return String(s)
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/U/g, 'V');
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function toBase32(num, len) {
  let out = '';
  let n = num >>> 0;
  for (let i = 0; i < len; i++) {
    out = ALPHABET[n & 31] + out;
    n = Math.floor(n / 32);
  }
  return out;
}

// Checksum block (4 chars) derived from normalized prefix + two payload blocks.
function checksumBlock(payloadNorm) {
  const h = fnv1a(normalize(PREFIX) + payloadNorm);
  return toBase32(h, 4);
}

// Validate a key string. Returns true if the checksum matches.
export function validateKey(key) {
  const norm = normalize(key);
  const pfx = normalize(PREFIX);
  if (!norm.startsWith(pfx)) return false;
  const body = norm.slice(pfx.length);
  if (body.length !== 12) return false; // 3 blocks x 4 chars
  const payload = body.slice(0, 8);
  const check = body.slice(8, 12);
  return checksumBlock(payload) === normalize(check);
}

// Mint a key from a numeric seed (deterministic, for pre-generating a batch).
export function mintKey(seed) {
  const a = toBase32(fnv1a('a' + seed), 4);
  const b = toBase32(fnv1a('b' + seed), 4);
  const payload = a + b;
  const check = checksumBlock(payload);
  return `${PREFIX}-${a}-${b}-${check}`;
}
