// The threat database: a signed list of known bad hashes, strings and package names. Data only, never code.
import { createHash, createPublicKey, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// The owner's public key goes here before the first release. While the list is empty, no downloaded database is accepted.
export const TRUSTED_KEYS = [];
// Set together with the site. While null, `update` needs --from.
export const UPDATE_URL = null;
export const DOMAIN = "spectorn.skill-check.threats.v1\n";
const MAX_FILE = 30_000_000, MAX_DATA = 80_000_000, STALE_DAYS = 14;

const LEADERBOARD = "skills.sh campaign, December 2026 (JFrog Security Research)";
// Works before the first update. Hashes and strings published by JFrog.
export const BUILTIN = {
  serial: 0, issued_at: "2026-12-22T00:00:00Z",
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
export function openDatabase(bytes, keys = TRUSTED_KEYS) {
  if (bytes.length > MAX_FILE) throw new Error("threat database is too large");
  const box = JSON.parse(bytes.toString("utf8"));
  if (typeof box.data !== "string" || typeof box.signature !== "string") throw new Error("not a threat database");
  const signature = Buffer.from(box.signature, "base64");
  // The signature is checked before the content is unpacked or parsed.
  const trusted = keys.some((k) => verify(null, Buffer.from(DOMAIN + box.data), createPublicKey(k), signature));
  if (!trusted) throw new Error("threat database is not signed by a trusted key");
  const db = JSON.parse(zlib.gunzipSync(Buffer.from(box.data, "base64"), { maxOutputLength: MAX_DATA }).toString("utf8"));
  if (db.format !== 1 || !Number.isSafeInteger(db.serial) || db.serial < 1 || Number.isNaN(Date.parse(db.issued_at))
    || ![db.hashes, db.strings, db.packages, db.packages?.npm, db.packages?.PyPI].every(isMap)) throw new Error("threat database has an unknown format");
  return db;
}

const merge = (db) => ({ ...db, hashes: { ...BUILTIN.hashes, ...db.hashes }, strings: { ...BUILTIN.strings, ...db.strings } });
export function loadThreats(dir, keys = TRUSTED_KEYS) {
  const file = path.join(dir, "threats.json");
  let bytes; try { bytes = fs.readFileSync(file); } catch (e) { if (e.code === "ENOENT") return { ...BUILTIN, problem: null }; return { ...BUILTIN, problem: e.message }; }
  // A damaged file falls back to the built-in list, and the caller must say so.
  try { return { ...merge(openDatabase(bytes, keys)), problem: null }; } catch (e) { return { ...BUILTIN, problem: e.message }; }
}

// With no update address there is nothing newer to fetch, so the built-in list only shows its date.
export const isStale = (db, now = Date.now()) => (db.serial > 0 || UPDATE_URL !== null) && now - Date.parse(db.issued_at) > STALE_DAYS * 86_400_000;
export const databaseId = (dir) => { try { const s = fs.statSync(path.join(dir, "threats.json"), { bigint: true }); return `${s.size}-${s.ctimeNs}-${s.ino}`; } catch { return "builtin"; } };

async function download(url, get) {
  if (new URL(url).protocol !== "https:") throw new Error("the threat database is only fetched over https");
  const res = await get(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const parts = []; let size = 0;
  for await (const part of res.body) { size += part.length; if (size > MAX_FILE) throw new Error("threat database is too large"); parts.push(part); }
  return Buffer.concat(parts);
}

export async function updateThreats(dir, { from = UPDATE_URL, keys = TRUSTED_KEYS, get = fetch } = {}) {
  if (!from) throw new Error("no update address is configured yet");
  const bytes = /^[a-z][a-z0-9+.-]+:\/\//i.test(from) ? await download(from, get) : fs.readFileSync(from);
  const next = openDatabase(bytes, keys);
  // Compare with the installed serial only if that file verifies, otherwise a damaged file could block updates.
  const now = loadThreats(dir, keys);
  if (next.serial < now.serial) throw new Error(`refused: serial ${next.serial} is older than the installed ${now.serial}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, `threats.${process.pid}.tmp`);
  fs.writeFileSync(temp, bytes, { mode: 0o600, flag: "wx" }); fs.renameSync(temp, path.join(dir, "threats.json"));
  return { serial: next.serial, issued_at: next.issued_at, changed: next.serial !== now.serial };
}

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
// "bad": this package or this exact release is malicious. "tainted": a real package that once had bad releases, no exact pin given.
export function packageStatus(db, ecosystem, name, version) {
  const key = ecosystem === "PyPI" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name;
  const list = db.packages[ecosystem]; if (!Object.hasOwn(list, key)) return null;
  if (list[key] === 1 || (version && list[key].includes(version))) return "bad";
  return /^\d/.test(version ?? "") ? null : "tainted";
}
