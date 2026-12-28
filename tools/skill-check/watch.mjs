// Keeps what the action rules need between calls, and writes down what they would have done. In this version nothing is refused
// here: the rules only watch. Kept on disk: hashes of addresses, and that a session has read a secret. No commands, no paths.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { judge, projectHosts, sshHosts } from "./actions.mjs";
import { note } from "./journal.mjs";
import { stateDir } from "./skill-check.mjs";
import { loadThreats, packageStatus } from "./threats.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), KEEP = 30 * 86_400_000;
const short = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const once = (f) => { let v; return () => (v ??= f()); };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const folder = (home) => path.join(stateDir(home), "watch");

export const watching = (home) => !fs.existsSync(path.join(folder(home), "off"));
export function setWatching(home, on) {
  const file = path.join(folder(home), "off"); fs.mkdirSync(folder(home), { recursive: true, mode: 0o700 });
  if (on) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, "", { mode: 0o600 });
}

// The context the rules ask for. Each part is read only when a rule needs it.
export function context(input, { home, roots }) {
  const cwd = input.cwd || process.cwd(), dir = folder(home), mark = path.join(dir, `secret-${short(String(input.session_id ?? ""))}`), list = path.join(dir, "addresses");
  const hosts = once(() => projectHosts(cwd)), ssh = once(() => sshHosts(home)), met = once(() => new Set(read(list).split("\n"))), db = once(() => loadThreats(stateDir(home), roots));
  const keep = (f) => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); f(); };
  return {
    home, cwd, own: [HERE, stateDir(home)], hosts, ssh, seen: (h) => met().has(short(h)), met: (h) => keep(() => fs.appendFileSync(list, `${short(h)}\n`, { mode: 0o600 })),
    malicious: (eco, name, version) => packageStatus(db(), eco, name, version) === "bad",
    session: { get secret() { return fs.existsSync(mark); }, set secret(v) { if (v) keep(() => fs.writeFileSync(mark, "", { mode: 0o600 })); } },
  };
}

export function watch(input, { home, roots, agent = "claude" }) {
  const project = path.basename(input.cwd || "").replace(/[^\p{L}\p{N}_. -]/gu, "_").slice(0, 60);
  try {
    if (!watching(home)) return [];
    const found = judge(input, context(input, { home, roots }));
    for (const { rule, id, verdict } of found) note(stateDir(home), { did: "would", rule, id, verdict, agent, project });
    return found;
  } catch { note(stateDir(home), { did: "would", rule: 0, id: "failed", agent, project }); return []; } // watching must never stop work
}

// Marks of sessions that ended long ago.
export function forget(home, now = Date.now()) {
  let names = []; try { names = fs.readdirSync(folder(home)); } catch { return; }
  for (const n of names) if (n.startsWith("secret-")) { const f = path.join(folder(home), n); try { if (now - fs.statSync(f).mtimeMs > KEEP) fs.rmSync(f, { force: true }); } catch { /* gone already */ } }
}
