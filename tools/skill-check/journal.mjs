// What the gate decided, one file per day on this computer. Commands are never written: they can hold passwords.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const KEEP_DAYS = 30, DAY = 86_400_000, NAME = /^journal-(\d{4}-\d\d-\d\d)\.jsonl$/;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function note(dir, entry, now = Date.now()) {
  // The journal informs, it does not decide: a full disk must not change a verdict.
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.appendFileSync(path.join(dir, `journal-${day(now)}.jsonl`), JSON.stringify({ at: now, ...entry }) + "\n", { mode: 0o600 }); return true; } catch { return false; }
}
const files = (dir) => { try { return fs.readdirSync(dir).filter((f) => NAME.test(f)).sort(); } catch { return []; } };
export function prune(dir, now = Date.now()) {
  for (const f of files(dir)) if (NAME.exec(f)[1] < day(now - KEEP_DAYS * DAY)) fs.rmSync(path.join(dir, f), { force: true });
}
export function history(dir, days = 7, now = Date.now()) {
  const out = []; const from = now - days * DAY;
  for (const f of files(dir)) {
    if (NAME.exec(f)[1] < day(from)) continue;
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) { try { const e = JSON.parse(line); if (e.at >= from && e.at <= now) out.push(e); } catch { /* a cut line */ } }
  }
  return out.sort((a, b) => a.at - b.at);
}

// The desktop app starts hooks without LANG, so the system setting is asked when the environment says nothing.
export function language(env = process.env, system = () => process.platform === "darwin" ? execFileSync("/usr/bin/defaults", ["read", "-g", "AppleLanguages"], { encoding: "utf8", timeout: 2000 }).replace(/[\s("]+/, "") : Intl.DateTimeFormat().resolvedOptions().locale) {
  let tag = [env.LC_ALL, env.LANG].find((v) => v && !/^(?:C|POSIX)\b/.test(v)); if (!tag) try { tag = system(); } catch { tag = ""; }
  return /^ru/i.test(tag) ? "ru" : "en";
}
