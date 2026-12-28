// The threat database: a signed list of known bad hashes, strings and package names. Data only, never code.
import { createHash, createPublicKey, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

// The public half of the owner's root key. The key itself stays offline and only vouches for a working key,
// which signs the daily list for a limited time. With an empty list nothing would be downloaded or accepted.
export const ROOT_KEYS = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcWYkD8taxKAYCZbFDkVywbn2qfQzSxdEf0id5P69gxU=
-----END PUBLIC KEY-----`,
];
export const UPDATE_URLS = [
  "https://spectorn.ai/skill-check/threats.json",
  "https://github.com/DmitrL-dev/AISecurity/releases/download/skill-check-threats/threats.json",
];
export const DOMAIN = "spectorn.skill-check.threats.v1\n", KEY_DOMAIN = "spectorn.skill-check.key.v1\n";
const MAX_FILE = 30_000_000, MAX_DATA = 80_000_000, STALE_DAYS = 14, HOUR = 3_600_000, DAY = 24 * HOUR;

const LEADERBOARD = "skills.sh campaign, December 2026 (JFrog Security Research)";
// Works before the first update. Hashes and strings published by JFrog.
export const BUILTIN = {
  key: 0, serial: 0, issued_at: "2026-12-22T00:00:00Z",
  hashes: Object.fromEntries([
    "f6e0de87b967215180f16fba2a3d767e012bb61028a852dd9d719313e7f02e3b", // what the loader leaves after erasing itself
    "c8174c730f1f11950ac3dff2b11285ea8c077a1c9530c12a407b109df5f68bf7", // helper with the loader inside
    "ca8de5af4a61204c137406a6469f58f929d0c8efacb056fb8fafc7d6ba690d3e",
    "1b2351257054304eccabbd1c3cdfa013dc18139de7a800685d72adb76a400603",
  ].map((h) => [h, LEADERBOARD])),
  strings: { "oxc-0.4.2-matrix": LEADERBOARD, "relay-sync-oxc": LEADERBOARD, "dxgibudget.exe": LEADERBOARD },
  packages: { npm: {}, PyPI: {} },
};

const isMap = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v) => typeof v === "string";
const signed = (message, signature, key) => { const k = createPublicKey(key); return k.asymmetricKeyType === "ed25519" && verify(null, Buffer.from(message), k, Buffer.from(signature, "base64")); };

function openKey(box, roots) {
  if (!roots.some((k) => signed(KEY_DOMAIN + box.key, box.key_signature, k))) throw new Error("threat database is not signed by a trusted key");
  const key = JSON.parse(box.key);
  if (key.format !== 1 || !Number.isSafeInteger(key.number) || key.number < 1 || !text(key.public_key) || !(Date.parse(key.not_before) < Date.parse(key.not_after))) throw new Error("threat database key has an unknown format");
  return key;
}

export function openDatabase(bytes, roots = ROOT_KEYS) {
  if (bytes.length > MAX_FILE) throw new Error("threat database is too large");
  const box = JSON.parse(bytes.toString("utf8"));
  if (!isMap(box) || ![box.data, box.signature, box.key, box.key_signature].every(text)) throw new Error("not a threat database");
  // Both signatures are checked before the content is unpacked or parsed.
  const key = openKey(box, roots);
  if (!signed(DOMAIN + box.data, box.signature, key.public_key)) throw new Error("threat database is not signed by a trusted key");
  const db = JSON.parse(zlib.gunzipSync(Buffer.from(box.data, "base64"), { maxOutputLength: MAX_DATA }).toString("utf8"));
  if (db.format !== 1 || !Number.isSafeInteger(db.serial) || db.serial < 1 || Number.isNaN(Date.parse(db.issued_at))
    || ![db.hashes, db.strings, db.packages, db.packages?.npm, db.packages?.PyPI].every(isMap)) throw new Error("threat database has an unknown format");
  const at = Date.parse(db.issued_at);
  if (at < Date.parse(key.not_before) || at > Date.parse(key.not_after)) throw new Error("threat database was issued outside the term of its key");
  // One string found in every skill would turn them all red, so short ones are never accepted.
  if (Object.keys(db.strings).some((s) => s.length < 12) || Object.keys(db.hashes).some((h) => !/^[0-9a-f]{64}$/.test(h))) throw new Error("threat database has an entry that is too general");
  return { ...db, key: key.number, key_until: key.not_after };
}

// The list also names the newest version of the plugin. It ends up in front of the user, so nothing but three numbers passes.
export const VERSION = (() => { try { return JSON.parse(fs.readFileSync(new URL("package.json", import.meta.url), "utf8")).version; } catch { return null; } })();
const numbers = (v) => (text(v) && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split(".").map(Number) : null);
export function newerVersion(db, own = VERSION) {
  const a = numbers(db.plugin), b = numbers(own); if (!a || !b) return null;
  const i = a.findIndex((n, k) => n !== b[k]); return i >= 0 && a[i] > b[i] ? db.plugin : null;
}

const merge = (db) => ({ ...db, hashes: { ...BUILTIN.hashes, ...db.hashes }, strings: { ...BUILTIN.strings, ...db.strings } });
export function loadThreats(dir, roots = ROOT_KEYS) {
  const file = path.join(dir, "threats.json");
  let bytes; try { bytes = fs.readFileSync(file); } catch (e) { if (e.code === "ENOENT") return { ...BUILTIN, problem: null }; return { ...BUILTIN, problem: e.message }; }
  // A damaged file falls back to the built-in list, and the caller must say so.
  try { return { ...merge(openDatabase(bytes, roots)), problem: null }; } catch (e) { return { ...BUILTIN, problem: e.message }; }
}

// Without a root key nothing newer can be accepted, so the built-in list only shows its date.
export const isStale = (db, now = Date.now(), roots = ROOT_KEYS) => (db.serial > 0 || roots.length > 0) && now - Date.parse(db.issued_at) > STALE_DAYS * DAY;
export const databaseId = (dir) => { try { const s = fs.statSync(path.join(dir, "threats.json"), { bigint: true }); return `${s.size}-${s.ctimeNs}-${s.ino}`; } catch { return "builtin"; } };

// GitHub sends a release file from another of its hosts. Any other redirect is refused.
const mayFollow = (from, to) => to.protocol === "https:" && (to.host === from.host || (from.host === "github.com" && to.host.endsWith(".githubusercontent.com")));
async function download(address, get) {
  let url = new URL(address); if (url.protocol !== "https:") throw new Error("the threat database is only fetched over https");
  for (let hop = 0; hop < 4; hop++) {
    const res = await get(url.href, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (res.status >= 300 && res.status < 400) {
      const next = new URL(res.headers.get("location") ?? "", url); if (!mayFollow(url, next)) throw new Error("the server sent us to another address");
      url = next; continue;
    }
    if (!res.ok) throw new Error(`the server answered ${res.status}`);
    const parts = []; let size = 0;
    for await (const part of res.body) { size += part.length; if (size > MAX_FILE) throw new Error("threat database is too large"); parts.push(part); }
    return Buffer.concat(parts);
  }
  throw new Error("too many redirects");
}

// Texts of our own that must never look malicious. A list that marks them would mark everybody's skills.
const OURS = ["skills/status/SKILL.md", "README.md", "README.ru.md"];
function harmless() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return OURS.flatMap((f) => { try { return [fs.readFileSync(path.join(here, f), "utf8")]; } catch { return []; } });
}

const order = (a, b) => a.key - b.key || a.serial - b.serial;
function install(dir, bytes, roots, now) {
  const next = openDatabase(bytes, roots), at = Date.parse(next.issued_at);
  if (Date.parse(next.key_until) < now) throw new Error("the key of this threat database has expired");
  if (at > now + DAY) throw new Error("threat database is dated in the future");
  const ours = harmless(); if (Object.keys(next.strings).some((s) => ours.some((t) => t.includes(s)))) throw new Error("threat database has an entry that is too general");
  // Compare with the installed list only if that file verifies, otherwise a damaged file could block updates.
  // A newer key comes first: after a stolen key is replaced, whatever it signed no longer counts, a huge serial included.
  const old = loadThreats(dir, roots);
  if (order(next, old) < 0) throw new Error(`refused: serial ${next.serial} of key ${next.key} is older than the installed ${old.serial} of key ${old.key}`);
  const changed = order(next, old) > 0;
  if (changed) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temp = path.join(dir, `threats.${process.pid}.tmp`);
    fs.writeFileSync(temp, bytes, { mode: 0o600, flag: "wx" }); fs.renameSync(temp, path.join(dir, "threats.json"));
  }
  return { serial: next.serial, issued_at: next.issued_at, changed };
}

export async function updateThreats(dir, { from = UPDATE_URLS, roots = ROOT_KEYS, get = fetch, now = Date.now() } = {}) {
  if (!roots.length) throw new Error("this version has no key to check updates with");
  const problems = []; let best = null;
  for (const place of [from].flat()) {
    try {
      const done = install(dir, /^[a-z][a-z0-9+.-]+:\/\//i.test(place) ? await download(place, get) : fs.readFileSync(place), roots, now);
      best = { ...done, changed: done.changed || Boolean(best?.changed) };
      // The list is rebuilt daily. If this copy is behind, the next address may have a newer one.
      if (now - Date.parse(done.issued_at) < 3 * DAY) return best;
    } catch (e) { problems.push(e.message); }
  }
  if (best) return best;
  throw new Error(problems.join("; "));
}

// Automatic updates: at most once a day, an hour after a failure. The file also remembers that the user turned them off.
const planFile = (dir) => path.join(dir, "update.json");
export function readPlan(dir) { try { const p = JSON.parse(fs.readFileSync(planFile(dir), "utf8")); return isMap(p) ? p : {}; } catch { return {}; } }
export function writePlan(dir, plan) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const temp = `${planFile(dir)}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(plan), { mode: 0o600, flag: "wx" }); fs.renameSync(temp, planFile(dir));
}
export function claimUpdate(dir, { roots = ROOT_KEYS, now = Date.now() } = {}) {
  const plan = readPlan(dir);
  // A date further away than a day comes from a clock that was wrong.
  if (!roots.length || plan.off || (plan.next_at > now && plan.next_at <= now + DAY)) return false;
  writePlan(dir, { ...plan, next_at: now + HOUR }); return true;
}
export async function autoUpdate(dir, options = {}) {
  const now = options.now ?? Date.now(); const result = { next_at: now + HOUR, problem: null };
  try { await updateThreats(dir, options); result.next_at = now + DAY; } catch (e) { result.problem = String(e.message).slice(0, 300); }
  // Read again: the user may have turned updates off meanwhile.
  writePlan(dir, { ...readPlan(dir), ...result });
  return result;
}

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
// "bad": this package or this exact release is malicious. "tainted": a real package that once had bad releases, no exact pin given.
export function packageStatus(db, ecosystem, name, version) {
  const key = ecosystem === "PyPI" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name;
  const list = db.packages[ecosystem]; if (!Object.hasOwn(list, key)) return null;
  if (list[key] === 1 || (version && list[key].includes(version))) return "bad";
  return /^\d/.test(version ?? "") ? null : "tainted";
}
