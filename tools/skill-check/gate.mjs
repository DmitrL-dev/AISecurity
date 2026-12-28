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
import { forget, watch } from "./watch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = ["skill-check.mjs", "threats.mjs", "gate.mjs"].map((f) => sha256(fs.readFileSync(path.join(HERE, f)))).join("").slice(0, 192);
// Commands that only look at or remove files. They stay allowed so a dangerous skill can be inspected and deleted.
const HARMLESS = new Set(["rm", "ls", "cat", "head", "tail", "file", "stat", "wc", "du", "shasum", "sha256sum", "grep", "remove-item", "get-content", "get-childitem"]);
// Skill names come from strangers and end up in front of the model, so nothing but plain name characters survives.
const label = (s) => s.replace(/[^\w.:-]/g, "_").slice(0, 60);
const slash = (s) => s.replaceAll("\\", "/");

function readCache(file, key) {
  try { const c = JSON.parse(fs.readFileSync(file, "utf8")); if (c.key === key && c.skills && c.folders) return c; } catch { /* rebuilt below */ }
  return { skills: {}, folders: {} };
}

// Without `matters` every skill is compared with its files. With it, only those that can change the answer: new ones, those with a
// file added or removed since the last look, and those the command may touch. The rest keep their last verdict.
export function survey(home, cwd, roots, matters, now) {
  const dir = stateDir(home), file = path.join(dir, "cache.json"), key = sha256(`${ENGINE}\n${databaseId(dir)}`);
  const cache = readCache(file, key), next = {}; let db = null;
  const found = findSkills(defaultRoots(home, cwd), cache.folders, now); let fresh = found.fresh;
  for (const { id, dir: where } of found.skills) {
    let row = cache.skills[id];
    if (!row || !matters || found.moved.has(id) || matters({ id, ...row, where, name: path.basename(where) })) {
      const mark = stamp(id);
      if (row?.mark !== mark) {
        db ??= loadThreats(dir, roots); const r = scanSkill(id, db); fresh = true;
        row = { mark, level: r.level, complete: r.complete, signs: r.signs.map((s) => s.id), prints: r.prints, scripts: Object.keys(r.prints).filter((f) => /\.\w+$/.test(f) && !/\.(?:md|txt|json|ya?ml|html|css|svg|png|jpe?g)$/i.test(f)).map((f) => path.posix.basename(f)) };
      }
    }
    next[id] = row; row.where = where;
  }
  // A full look also forgets what is gone. A quick one keeps the skills of other projects.
  if (fresh || (!matters && Object.keys(cache.skills).length !== Object.keys(next).length)) {
    const all = matters ? { key, skills: { ...cache.skills, ...next }, folders: { ...cache.folders, ...found.seen } } : { key, skills: next, folders: found.seen };
    // The cache only saves time, so failing to write it must not decide anything.
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const temp = `${file}.${process.pid}.tmp`; fs.writeFileSync(temp, JSON.stringify(all), { mode: 0o600, flag: "wx" }); fs.renameSync(temp, file); } catch { /* next call rescans */ }
  }
  return Object.entries(next).map(([id, r]) => ({ id, name: path.basename(r.where), ...r }));
}

const onlyLooks = (command) => !/[`<>]|\$\(/.test(command) && command.split(/[;&|\n]+/).map((s) => s.trim()).filter(Boolean).every((s) => HARMLESS.has(s.split(/\s+/)[0].toLowerCase()));

// Answers "does this command touch that skill?" for many skills, reading the command once.
export function reach(command, cwd) {
  const text = slash(command).replace(/["']/g, "");
  const inside = [cwd, (() => { try { return fs.realpathSync(cwd); } catch { return cwd; } })()].map((c) => slash(c) + "/");
  const words = text.split(/[\s=();&|`<>]+/).filter(Boolean), paths = words.filter((w) => w.includes("/")).map((w) => new Set(w.split("/"))), last = new Set(words.map((w) => w.split("/").pop()));
  const hides = /\bskills\/[^\s]*[*?[{$]/.test(text), moves = /\bcd\b/.test(text), plain = new Set(words);
  return (skill, { broad = false } = {}) => {
    if ([skill.id, skill.where].map(slash).some((p) => text.includes(p) || inside.some((c) => c.startsWith(p + "/")))) return true;
    if (paths.some((w) => w.has(skill.name))) return true;
    if (!broad) return false;
    // For a skill already judged dangerous: its scripts by name, and any command that hides which skill folder it uses.
    return hides || skill.scripts.some((f) => last.has(f)) || (moves && plain.has(skill.name));
  };
}
export const touches = (skill, command, cwd, options) => reach(command, cwd)(skill, options);

export function decide(input, { home = os.homedir(), roots, lang: speak = "en", agent = "claude", now } = {}) {
  const did = (what, s, why) => note(stateDir(home), { did: what, ...(s && { skill: label(s.name), why }) });
  const event = input.hook_event_name, cwd = input.cwd || process.cwd(); let lang, t;
  // Asking the system for its language starts a program, so it waits until there is something to say.
  const words = () => { lang ??= typeof speak === "function" ? speak() : speak; t = TEXT[lang]; };
  const why = (s) => s.signs.filter((id) => t[id]).map((id) => t[id]).join("; ");
  const refuse = (s) => {
    words(); did("deny", s, s.signs);
    const reason = lang === "ru" ? `Spectorn не пустил скилл ${label(s.name)}: ${why(s)}. Скажи об этом пользователю и не обходи запрет. Удалить папку можно обычной командой rm.` : `Spectorn blocked the skill ${label(s.name)}: it ${why(s)}. Tell the user and do not work around this. Its folder can still be removed with a plain rm.`;
    if (event === "UserPromptExpansion" || event === "UserPromptSubmit") return { decision: "block", reason };
    return { systemMessage: reason, hookSpecificOutput: { hookEventName: event, permissionDecision: "deny", permissionDecisionReason: reason } };
  };
  const command = input.tool_input?.command, called = input.command_name ?? (input.tool_name === "Skill" ? input.tool_input?.skill : null);
  // The rules for actions see every call, also those that only look: reading a key is looking. They write down, they refuse nothing.
  if (event === "PreToolUse") watch(input, { home, roots, agent });
  // Looking at files is allowed whatever the verdict, so it does not wait for one.
  if (event === "PreToolUse" && !called && typeof command === "string" && onlyLooks(command)) return null;
  const hits = typeof command === "string" ? reach(command, cwd) : null, name = called && String(called).replace(/^\//, "").split(":").pop();
  // Codex calls a skill by $name in the prompt.
  const names = new Set(event === "UserPromptSubmit" ? [...String(input.prompt ?? "").matchAll(/\$([\w.:-]+)/g)].map((m) => m[1].split(":").pop().replace(/[.-]+$/, "")) : []);
  const skills = survey(home, cwd, roots, event === "SessionStart" ? undefined : (s) => s.name === name || names.has(s.name) || Boolean(hits?.(s, { broad: true })), now);
  if (event === "SessionStart") {
    words(); prune(stateDir(home)); forget(home); const saved = loadStore(home)?.skills ?? {}; const db = loadThreats(stateDir(home), roots); did("session");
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
    const bad = skills.find((s) => s.level === "RED" && names.has(s.name)); if (bad) return refuse(bad);
    did("pass"); return null;
  }
  if (called) {
    const bad = skills.find((s) => s.level === "RED" && s.name === name);
    if (bad) return refuse(bad);
  }
  if (typeof command !== "string") { did("pass"); return null; }
  const bad = skills.find((s) => s.level === "RED" && hits(s, { broad: true }));
  if (bad) return refuse(bad);
  if (event !== "PreToolUse") { did("pass"); return null; }
  // Not judged dangerous, but no longer what the user saved, or too big to check: the user decides.
  const saved = loadStore(home)?.skills ?? {};
  const doubt = skills.find((s) => (!s.complete || (saved[s.id] && compare(saved[s.id], s.prints).length)) && hits(s));
  if (!doubt) { did("pass"); return null; }
  words(); did("ask", doubt, [doubt.complete ? "changed" : "unread"]);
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
  // `watch` is for tools that only the watching rules look at, so nothing that goes wrong there may stop the tool.
  if (process.argv[2] === "watch") try { watch(JSON.parse(fs.readFileSync(0, "utf8")), { home: os.homedir(), agent: process.argv[3] === "codex" ? "codex" : "claude" }); } catch { /* not our input */ }
  // A failed check refuses: 2 blocks in both agents, while any other code would let Codex go on.
  else try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const answer = decide(input, { lang: language, agent: process.argv[2] === "codex" ? "codex" : "claude" });
    if (answer) console.log(JSON.stringify(answer));
    if (input.hook_event_name === "SessionStart") refresh(os.homedir());
  } catch (e) { note(stateDir(os.homedir()), { did: "error", why: [String(e.message).slice(0, 200)] }); console.error(`Spectorn: the skill check failed, so nothing runs. ${e.message}`); process.exitCode = 2; }
}
