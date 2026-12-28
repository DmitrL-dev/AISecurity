#!/usr/bin/env node
// Hook for Claude Code and Codex. Runs before a skill loads and before a command starts, and refuses dangerous skills.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { language, note, prune } from "./journal.mjs";
import { TEXT, compare, defaultRoots, findSkills, loadStore, notice, scanSkill, stamp, stateDir, summary } from "./skill-check.mjs";
import { claimUpdate, databaseId, loadThreats, sha256 } from "./threats.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = ["skill-check.mjs", "threats.mjs", "gate.mjs"].map((f) => sha256(fs.readFileSync(path.join(HERE, f)))).join("").slice(0, 192);
// Commands that only look at or remove files. They stay allowed so a dangerous skill can be inspected and deleted.
const HARMLESS = new Set(["rm", "ls", "cat", "head", "tail", "file", "stat", "wc", "du", "shasum", "sha256sum", "grep", "remove-item", "get-content", "get-childitem"]);
// Skill names come from strangers and end up in front of the model, so nothing but plain name characters survives.
const label = (s) => s.replace(/[^\w.:-]/g, "_").slice(0, 60);
const slash = (s) => s.replaceAll("\\", "/");

function readCache(file, key) {
  try { const c = JSON.parse(fs.readFileSync(file, "utf8")); if (c.key === key && c.skills) return c.skills; } catch { /* rebuilt below */ }
  return {};
}

export function survey(home, cwd, roots) {
  const dir = stateDir(home), file = path.join(dir, "cache.json"), key = sha256(`${ENGINE}\n${databaseId(dir)}`);
  const cache = readCache(file, key), next = {}; let db = null, fresh = false;
  for (const { id, dir: where } of findSkills(defaultRoots(home, cwd))) {
    const mark = stamp(id); let row = cache[id];
    if (row?.mark !== mark) {
      db ??= loadThreats(dir, roots); const r = scanSkill(id, db); fresh = true;
      row = { mark, level: r.level, complete: r.complete, signs: r.signs.map((s) => s.id), prints: r.prints, scripts: Object.keys(r.prints).filter((f) => /\.\w+$/.test(f) && !/\.(?:md|txt|json|ya?ml|html|css|svg|png|jpe?g)$/i.test(f)).map((f) => path.posix.basename(f)) };
    }
    next[id] = row; row.where = where;
  }
  if (fresh || Object.keys(cache).length !== Object.keys(next).length) {
    // The cache only saves time, so failing to write it must not decide anything.
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const temp = `${file}.${process.pid}.tmp`; fs.writeFileSync(temp, JSON.stringify({ key, skills: next }), { mode: 0o600, flag: "wx" }); fs.renameSync(temp, file); } catch { /* next call rescans */ }
  }
  return Object.entries(next).map(([id, r]) => ({ id, name: path.basename(r.where), ...r }));
}

const onlyLooks = (command) => !/[`<>]|\$\(/.test(command) && command.split(/[;&|\n]+/).map((s) => s.trim()).filter(Boolean).every((s) => HARMLESS.has(s.split(/\s+/)[0].toLowerCase()));

export function touches(skill, command, cwd, { broad = false } = {}) {
  const text = slash(command).replace(/["']/g, "");
  const places = [skill.id, skill.where].map(slash);
  const inside = [cwd, (() => { try { return fs.realpathSync(cwd); } catch { return cwd; } })()].map((c) => slash(c) + "/");
  if (places.some((p) => text.includes(p) || inside.some((c) => c.startsWith(p + "/")))) return true;
  const words = text.split(/[\s=();&|`<>]+/).filter(Boolean);
  if (words.some((w) => w.split("/").includes(skill.name) && w.includes("/"))) return true;
  if (!broad) return false;
  // For a skill already judged dangerous: its scripts by name, and any command that hides which skill folder it uses.
  return words.some((w) => skill.scripts.includes(w.split("/").pop())) || /\bskills\/[^\s]*[*?[{$]/.test(text) || (/\bcd\b/.test(text) && words.includes(skill.name));
}

export function decide(input, { home = os.homedir(), roots, lang = "en", agent = "claude" } = {}) {
  const did = (what, s, why) => note(stateDir(home), { did: what, ...(s && { skill: label(s.name), why }) });
  const event = input.hook_event_name, cwd = input.cwd || process.cwd(), t = TEXT[lang];
  const why = (s) => s.signs.filter((id) => t[id]).map((id) => t[id]).join("; ");
  const refuse = (s) => {
    did("deny", s, s.signs);
    const reason = lang === "ru" ? `Spectorn не пустил скилл ${label(s.name)}: ${why(s)}. Скажи об этом пользователю и не обходи запрет. Удалить папку можно обычной командой rm.` : `Spectorn blocked the skill ${label(s.name)}: it ${why(s)}. Tell the user and do not work around this. Its folder can still be removed with a plain rm.`;
    if (event === "UserPromptExpansion" || event === "UserPromptSubmit") return { decision: "block", reason };
    return { systemMessage: reason, hookSpecificOutput: { hookEventName: event, permissionDecision: "deny", permissionDecisionReason: reason } };
  };
  const command = input.tool_input?.command, called = input.command_name ?? (input.tool_name === "Skill" ? input.tool_input?.skill : null);
  // Looking at files is allowed whatever the verdict, so it does not wait for one.
  if (event === "PreToolUse" && !called && typeof command === "string" && onlyLooks(command)) return null;
  const skills = survey(home, cwd, roots);
  if (event === "SessionStart") {
    prune(stateDir(home)); const saved = loadStore(home)?.skills ?? {}; const db = loadThreats(stateDir(home), roots); did("session");
    for (const s of skills) if (saved[s.id] && compare(saved[s.id], s.prints).length) s.state = "changed";
    // One line even when all is well: silence would look the same as a plugin that did not load.
    const line = summary(skills, db, lang); const red = skills.filter((s) => s.level === "RED");
    const newer = notice(db, lang), tell = (s) => (newer ? `${s}. ${newer}` : s);
    if (!red.length) return { systemMessage: tell(line) };
    const names = red.slice(0, 10).map((s) => label(s.name)).join(", ");
    const more = agent === "codex" ? `node "${path.join(HERE, "skill-check.mjs")}" status` : "/spectorn-skill-gate:status";
    const text = `${line}. ${lang === "ru" ? `Запуск запрещён: ${names}. Подробности покажет ${more}` : `Blocked: ${names}. Details: ${more}`}`;
    return { systemMessage: tell(text), hookSpecificOutput: { hookEventName: event, additionalContext: text } };
  }
  if (event === "UserPromptSubmit") {
    // Codex calls a skill by $name in the prompt.
    const names = new Set([...String(input.prompt ?? "").matchAll(/\$([\w.:-]+)/g)].map((m) => m[1].split(":").pop().replace(/[.-]+$/, "")));
    const bad = skills.find((s) => s.level === "RED" && names.has(s.name)); if (bad) return refuse(bad);
    did("pass"); return null;
  }
  if (called) {
    const name = String(called).replace(/^\//, "").split(":").pop(); const bad = skills.find((s) => s.level === "RED" && s.name === name);
    if (bad) return refuse(bad);
  }
  if (typeof command !== "string") { did("pass"); return null; }
  const bad = skills.find((s) => s.level === "RED" && touches(s, command, cwd, { broad: true }));
  if (bad) return refuse(bad);
  if (event !== "PreToolUse") { did("pass"); return null; }
  // Not judged dangerous, but no longer what the user saved, or too big to check: the user decides.
  const saved = loadStore(home)?.skills ?? {};
  const doubt = skills.find((s) => (!s.complete || (saved[s.id] && compare(saved[s.id], s.prints).length)) && touches(s, command, cwd));
  if (!doubt) { did("pass"); return null; }
  did("ask", doubt, [doubt.complete ? "changed" : "unread"]);
  const reason = `Spectorn, ${label(doubt.name)}: ${doubt.complete ? t.changed : t.unread}`;
  // Codex has no "ask" and would let the command run, so there the answer is no until the user saves the skill again.
  if (agent === "codex") return { hookSpecificOutput: { hookEventName: event, permissionDecision: "deny", permissionDecisionReason: `${reason}. ${t.confirm}` } };
  return { hookSpecificOutput: { hookEventName: event, permissionDecision: "ask", permissionDecisionReason: reason } };
}

// The download runs on its own, so a slow network never holds up a session, and a failure changes no verdict.
export function refresh(home, { roots, start = spawn } = {}) {
  try {
    if (!claimUpdate(stateDir(home), { roots })) return false;
    const child = start(process.execPath, [path.join(HERE, "skill-check.mjs"), "update", "--auto"], { cwd: home, detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {}); child.unref(); return true;
  } catch { return false; }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // A failed check refuses: 2 blocks in both agents, while any other code would let Codex go on.
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const answer = decide(input, { lang: language(), agent: process.argv[2] === "codex" ? "codex" : "claude" });
    if (answer) console.log(JSON.stringify(answer));
    if (input.hook_event_name === "SessionStart") refresh(os.homedir());
  } catch (e) { note(stateDir(os.homedir()), { did: "error", why: [String(e.message).slice(0, 200)] }); console.error(`Spectorn: the skill check failed, so nothing runs. ${e.message}`); process.exitCode = 2; }
}
