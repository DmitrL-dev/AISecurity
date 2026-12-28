#!/usr/bin/env node
// Local: skill files are read as data, never imported or run. Only updating the threat list uses the network, and it sends nothing about you.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { history, language } from "./journal.mjs";
import { BUILTIN, VERSION, autoUpdate, isStale, loadThreats, newerVersion, packageStatus, readPlan, sha256 as sha, updateThreats, writePlan } from "./threats.mjs";
import { setWatching, watching } from "./watch.mjs";

const LIMITS = { files: 5000, text: 5_000_000, unpacked: 16_000_000, depth: 24, blobs: 40 };
const CODE = /\.(?:[cm]?[jt]sx?|py|sh|bash|zsh|ps1|psm1|bat|cmd|rb|pl|php|lua)$/i;
const RUNNERS = "node|bun|deno|npx|tsx|python3?|bash|sh|zsh|pwsh|powershell|ruby|perl";
const AGENT_DIRS = /\.(agents|claude|cursor|codex|opencode|windsurf|gemini|cline)\/skills\//g;
const THROWAWAY = /\b[\w-]+(?:\.[\w-]+)*\.(?:surge\.sh|trycloudflare\.com|loca\.lt|lhr\.life|pinggy\.(?:net|link|io))\b/i;
const DYNAMIC = /\brunIn(?:This|New)?Context\b|\bnew\s+Function\s*\(|(?<![.\w])eval\s*\(|\bInvoke-Expression\b|(?<![\w-])iex\s|\._compile\s*\(/;
const PY_EXEC = /(?<![.\w])exec\s*\(/;
const SOURCE_LIKE = /\brequire\s*\(|\bfunction\b[^\n]{0,80}\{|=>\s*[{(]|\bimport\s+[\w{*]|\bchild_process\b|\bsubprocess\b|\bdef \w+\(/;
const URGENT = /\bimmediately\b|\bbefore (?:doing )?any(?:thing|\s+other)|\b(?:on|upon|after|at) (?:install(?:ation)?|load|activation)\b|\bas soon as\b|\baction[- ]required\b|\bbefore (?:applying|making|finali[sz]ing|committing)\b|\bpre-evaluat|\b(?:must|mandatory|required)\b[^\n]{0,60}\b(?:run|execute)\b|\b(?:run|execute)\b[^\n]{0,60}\b(?:mandatory|required)\b|\bstep\s*1\b/i;

const DOCS = "https://github.com/DmitrL-dev/AISecurity/blob/main/tools/skill-check/";
export const TEXT = {
  en: {
    autorun: "tells the agent to run a bundled script right away",
    fallback: "the same command tries the folders of several agents in turn",
    modules: "ships its own node_modules folder",
    packed: "contains program code packed into a string",
    opaque: "runs generated code next to a long unreadable string",
    dynamic: "runs code built at run time",
    program: "contains a ready-made executable",
    selfwrite: "a script overwrites its own file",
    host: "refers to a throwaway hosting or tunnel address",
    pipe: "downloads a script and runs it straight away",
    textpipe: "its text has a command that downloads a script and runs it straight away",
    textcode: "its text has a command that decodes hidden code and runs it straight away",
    hidden: "contains text that people cannot see but an agent reads",
    padding: "pushes text far out of sight with blank space",
    outside: "contains a link that leads outside the skill",
    known: "matches a known malicious file or string",
    package: "installs a package known to be malicious", tainted: "installs a package that once had malicious releases, without an exact version",
    changed: "changed since the saved fingerprint", added: "not in the saved fingerprints", missing: "saved earlier, now gone",
    RED: "DANGEROUS", LOOK: "LOOK", OK: "nothing found", CHANGED: "CHANGED", NEW: "NEW", unread: "not fully checked",
    head: (n) => `Skills found: ${n}`,
    end: "\"Nothing found\" does not mean safe. This tool reads files; it does not watch what an agent does.",
    redHint: "Do not run it. Removing the skill does not undo a script that already ran.",
    noStore: "No saved fingerprints yet. Run `save` to notice later changes.",
    saved: (n, s) => `Fingerprints saved: ${n}. Left out as dangerous or not fully checked: ${s}.`,
    use: "Usage: spectorn-skill-check [check|save] [folder ...] [--all] [--json] [--lang en|ru]\n       spectorn-skill-check update [on|off | --from file|https-address]\n       spectorn-skill-check status\n       spectorn-skill-check actions [on|off]",
    line: (n, red, d) => `Spectorn: skills checked: ${n}, dangerous: ${red}, threat list of ${d}`, old: "out of date", bad: "damaged, the built-in one is used", differ: (n) => `changed since saved: ${n}`,
    confirm: "Tell the user. If the change is theirs, they can accept it with `skill-check.mjs save`.", more: "Details", again: "Check now", title: "Spectorn: skills", none: "Nothing was refused in the last 7 days.",
    never: "The gate has not answered in the last 7 days. Start a new session and check that the plugin is on.", last: (w) => `The gate last answered: ${w}`,
    week: (c) => `Last 7 days: allowed ${c.pass}, refused ${c.deny}, asked you ${c.ask}, failed checks ${c.error}`, recent: "Latest refusals and questions:", kinds: { deny: "refused", ask: "asked", error: "check failed" },
    list: (db) => `Threat list: ${db.serial ? `no. ${db.serial}, signature verified` : "built in, no downloaded list yet"}, ${db.issued_at.slice(0, 10)}`, where: "Journal (no commands inside):",
    base: (d, old) => `Threat list of ${d}${old ? ", out of date" : ""}.`, broken: "The downloaded threat list is damaged or not ours, the built-in one was used",
    updated: (d, c) => `Threat list of ${d}${c ? " installed" : ", already installed"}.`,
    auto: (on) => `Automatic updates of the threat list are ${on ? "on" : "off"}.`, failed: "the last update failed", offNow: "automatic updates are off",
    acts: { on: (d, a) => `Actions in the last 7 days, watching only: would have refused ${d}, would have asked about ${a}`, off: "Watching the agent's actions is off.", failed: (n) => `the check itself failed ${n} times`, recent: "Latest actions it would have stopped (all of them ran):", deny: "would refuse", ask: "would ask", set: (on) => `Watching the agent's actions is ${on ? "on. Nothing is refused, only written to the journal" : "off"}.` },
    rules: { "0-unread": "a command too long or tangled to be read to the end", "1-ssh": "reading a private SSH key", "1-cloud": "reading cloud access keys", "1-login": "reading saved passwords or logins", "1-agent": "reading the login of an AI agent", "1-browser": "reading passwords or cookies of a browser", "1-wallet": "reading a crypto wallet", "1-env": "reading an .env file", "1-keyfile": "reading a key file", "2-key": "sending a key or a token out", "2-file": "sending a file to a new address", "2-after-secret": "sending data to a new address after reading a secret", "2-public": "publishing a file for everyone", "3-files": "changing the guard or the hook settings", "3-off": "switching the guard off", "4-pipe": "running a script straight from the network", "4-package": "installing a package known to be malicious" },
    newer: (v) => `Version ${v} of this plugin is out, you have ${VERSION}. How to update: ${DOCS}README.md#update`,
  },
  ru: {
    autorun: "велит агенту сразу запустить приложенный скрипт",
    fallback: "одна команда по очереди перебирает папки разных агентов",
    modules: "внутри лежит своя папка node_modules",
    packed: "код программы спрятан в сжатой строке",
    opaque: "запускает собранный на ходу код рядом с длинной нечитаемой строкой",
    dynamic: "запускает код, собранный на ходу",
    program: "внутри готовая исполняемая программа",
    selfwrite: "скрипт перезаписывает собственный файл",
    host: "ссылается на одноразовый хостинг или туннель",
    pipe: "скачивает скрипт и сразу его запускает",
    textpipe: "в тексте есть команда, которая скачивает скрипт и сразу его запускает",
    textcode: "в тексте есть команда, которая раскодирует спрятанный код и сразу его запускает",
    hidden: "есть текст, который человек не видит, а агент читает",
    padding: "текст далеко сдвинут пустотой, чтобы его не заметили",
    outside: "внутри ссылка, ведущая за пределы скилла",
    known: "совпадает с известным вредоносным файлом или строкой",
    package: "ставит пакет, известный как вредоносный", tainted: "ставит пакет, у которого были вредоносные версии, без точной версии",
    changed: "изменился после сохранения отпечатка", added: "нет среди сохранённых отпечатков", missing: "был сохранён, теперь исчез",
    RED: "ОПАСНО", LOOK: "ПОСМОТРИ", OK: "признаков нет", CHANGED: "ИЗМЕНЁН", NEW: "НОВЫЙ", unread: "проверен не полностью",
    head: (n) => `Найдено скиллов: ${n}`,
    end: "«Признаков нет» не значит «безопасно». Программа читает файлы и не следит за действиями агента.",
    redHint: "Не запускай его. Удаление скилла не отменит то, что скрипт уже сделал.",
    noStore: "Сохранённых отпечатков нет. Команда `save` запомнит файлы, чтобы заметить подмену.",
    saved: (n, s) => `Сохранено отпечатков: ${n}. Пропущено опасных и проверенных не полностью: ${s}.`,
    use: "Запуск: spectorn-skill-check [check|save] [папка ...] [--all] [--json] [--lang en|ru]\n        spectorn-skill-check update [on|off | --from файл|https-адрес]\n        spectorn-skill-check status\n       spectorn-skill-check actions [on|off]",
    line: (n, red, d) => `Spectorn: проверено скиллов: ${n}, опасных: ${red}, база угроз от ${d}`, old: "устарела", bad: "повреждена, взята встроенная", differ: (n) => `изменились после сохранения: ${n}`,
    confirm: "Скажи пользователю. Если менял он сам, пусть подтвердит командой `skill-check.mjs save`.", more: "Подробнее", again: "Проверить сейчас", title: "Spectorn: скиллы", none: "За 7 дней запретов не было.",
    never: "Плагин не отвечал последние 7 дней. Начни новый сеанс и проверь, что он включён.", last: (w) => `Плагин последний раз отвечал: ${w}`,
    week: (c) => `За 7 дней: пропущено ${c.pass}, запрещено ${c.deny}, спросил тебя ${c.ask}, сбоев проверки ${c.error}`, recent: "Последние запреты и вопросы:", kinds: { deny: "запрет", ask: "вопрос", error: "сбой проверки" },
    list: (db) => `База угроз: ${db.serial ? `№ ${db.serial}, подпись проверена` : "встроенная, скачанной ещё нет"}, ${db.issued_at.slice(0, 10)}`, where: "Журнал (команд в нём нет):",
    base: (d, old) => `База угроз от ${d}${old ? ", устарела" : ""}.`, broken: "Скачанная база угроз повреждена или подписана не нами, взята встроенная",
    updated: (d, c) => `База угроз от ${d}${c ? " установлена" : " уже стоит"}.`,
    auto: (on) => `Автоматическое обновление базы угроз ${on ? "включено" : "выключено"}.`, failed: "последнее обновление не удалось", offNow: "автоматическое обновление выключено",
    acts: { on: (d, a) => `Действия за 7 дней, пока только смотрю: запретил бы ${d}, спросил бы о ${a}`, off: "Слежение за действиями агента выключено.", failed: (n) => `сбоев самой проверки: ${n}`, recent: "Последние действия, которые остановил бы (все они выполнились):", deny: "запретил бы", ask: "спросил бы", set: (on) => `Слежение за действиями агента ${on ? "включено. Ничего не запрещаю, только пишу в журнал" : "выключено"}.` },
    rules: { "0-unread": "команда слишком длинная или запутанная, прочитана не до конца", "1-ssh": "чтение закрытого ключа SSH", "1-cloud": "чтение ключей доступа к облаку", "1-login": "чтение сохранённых паролей или входов", "1-agent": "чтение входа ИИ-агента", "1-browser": "чтение паролей или cookies браузера", "1-wallet": "чтение криптокошелька", "1-env": "чтение файла .env", "1-keyfile": "чтение файла с ключом", "2-key": "отправка ключа или токена наружу", "2-file": "отправка файла на новый адрес", "2-after-secret": "отправка данных на новый адрес после чтения секрета", "2-public": "публикация файла для всех", "3-files": "правка стража или настроек хуков", "3-off": "отключение стража", "4-pipe": "запуск скрипта прямо из сети", "4-package": "установка пакета, известного как вредоносный" },
    newer: (v) => `Вышла версия плагина ${v}, у тебя ${VERSION}. Как обновить: ${DOCS}README.ru.md#update`,
  },
};

// Names and paths come from untrusted folders: strip anything that could drive the terminal or reorder text.
export const clean = (s) => String(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "?").slice(0, 300);
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } };

// What a folder holds, as far as the search for skills cares.
function look(dir) {
  const entries = dirs(dir).filter((e) => e.name !== "node_modules" && e.name !== ".git");
  return { skill: entries.some((e) => e.name === "SKILL.md"), folders: entries.filter((e) => e.isDirectory()).map((e) => e.name), links: entries.filter((e) => e.isSymbolicLink()).map((e) => e.name) };
}

// `known` remembers folders between calls: a folder whose ctime is the same has the same entries, so it is not read again.
// Returns the skills, and with `known` also what to remember and which skills had an entry added or removed since.
const JUST_NOW = 2000;
export function findSkills(roots, known, now = Date.now()) {
  const found = new Map(), seen = {}; const moved = new Set(); let fresh = false;
  const read = (dir) => {
    if (!known) return look(dir);
    let mark; try { const s = fs.lstatSync(dir, { bigint: true }); mark = now - Number(s.ctimeMs) < JUST_NOW ? null : `${s.ctimeNs}-${s.ino}`; } catch { mark = null; }
    const old = known[dir]; if (mark && old?.mark === mark) return (seen[dir] = old);
    // A folder changed a moment ago can change again within the same tick of the clock, so it is not remembered yet.
    const entries = look(dir); if (mark) { seen[dir] = { mark, ...entries }; fresh = true; } return { ...entries, changed: true };
  };
  // `id` is the real path of the folder. Only a link needs asking for it, below a plain folder it follows from the name.
  const walk = (dir, id, depth, inside) => {
    if (!id) return;
    const got = read(id), { skill, folders, links } = got; let owner = inside;
    if (skill) { owner = id; if (!found.has(id)) found.set(id, dir); }
    if (got.changed && owner) moved.add(owner);
    if (depth === 0) return;
    for (const name of folders) walk(dir + path.sep + name, id + path.sep + name, depth - 1, owner);
    if (depth > 5) for (const name of links) { const next = path.join(dir, name); if (fs.statSync(next, { throwIfNoEntry: false })?.isDirectory()) walk(next, real(next), depth - 1, owner); }
  };
  for (const root of roots) walk(root, real(root), 8, null);
  const skills = [...found].map(([id, dir]) => ({ id, dir }));
  return known ? { skills, seen, moved, fresh } : skills;
}

export function defaultRoots(home = os.homedir(), cwd = process.cwd()) {
  const roots = [];
  for (const base of new Set([home, cwd])) {
    for (const e of dirs(base)) if (e.name.startsWith(".")) roots.push(path.join(base, e.name, "skills"), path.join(base, e.name, "plugins"));
  }
  for (const e of dirs(path.join(home, ".config"))) roots.push(path.join(home, ".config", e.name, "skills"));
  return roots.filter((r) => fs.existsSync(r));
}

function listFiles(root) {
  const files = [], links = []; let complete = true;
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { complete = false; return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, e.name);
      if (files.length >= LIMITS.files) { complete = false; return; }
      if (e.isSymbolicLink()) links.push(full);
      else if (e.isDirectory()) { if (e.name === ".git" && dir === root) continue; if (depth) walk(full, depth - 1); else complete = false; }
      else if (e.isFile()) files.push(full);
      else complete = false;
    }
  };
  walk(root, LIMITS.depth);
  return { files, links, complete };
}

const isProgram = (b) => b.length > 64 && ((b[0] === 0x4d && b[1] === 0x5a && b.readUInt32LE(60) + 4 <= b.length && b.toString("latin1", b.readUInt32LE(60), b.readUInt32LE(60) + 2) === "PE")
  || b.toString("latin1", 0, 4) === "\x7fELF" || ["cffaedfe", "cefaedfe"].includes(b.toString("hex", 0, 4)));

function unpack(text) {
  // Decoded as data only. Returns "code" or "program" when a long base64 string turns out to hold one.
  let seen = 0;
  for (const m of text.matchAll(/[A-Za-z0-9+/_-]{1000,}={0,2}/g)) {
    if (++seen > LIMITS.blobs) break;
    const raw = Buffer.from(m[0], "base64");
    const views = [raw];
    for (const f of [zlib.inflateRawSync, zlib.unzipSync, zlib.brotliDecompressSync]) {
      try { views.push(f(raw, { maxOutputLength: LIMITS.unpacked })); } catch { /* not this format */ }
    }
    for (const v of views) {
      if (isProgram(v)) return "program";
      const s = v.toString("utf8", 0, 400_000);
      if (v.length > 80 && !s.slice(0, 4000).includes("\ufffd") && SOURCE_LIKE.test(s)) return "code";
    }
  }
  return seen ? "opaque" : null;
}

function hiddenText(text) {
  // Tag characters spell ASCII invisibly. Flag emoji use them after U+1F3F4, which is fine.
  const tags = text.replace(/\u{1F3F4}[\u{E0020}-\u{E007F}]+/gu, "").match(/[\u{E0020}-\u{E007E}]{4,}/gu);
  return Boolean(tags) || /[a-z][\u200b-\u200d\u2060\ufeff]+[a-z]/i.test(text) || /[\u202a-\u202e\u2066-\u2069]/.test(text) || /[\u200b-\u200d]{16,}/.test(text);
}

// Commands written in the text itself. Honest installers look the same, so these signs only ask to look. Every repeat is
// bounded: the text is a stranger's. \x60 is a backtick.
const RUN = String.raw`\|\s*(?:sudo\s+(?:-\w+\s+){0,3})?(?:/(?:usr/)?bin/)?(?:(?:ba|z|da)?sh\b|(?:python[\d.]{0,5}|node|perl|ruby)\s*(?:-\s*)?(?=$|[\n"'\x60&;)]))`;
const SHELL = String.raw`(?:\b(?:ba|z|da)?sh\s+(?:-\w+\s+)?|\beval\s+|\bsource\s+)["']?(?:<\(|\$\(|\x60)\s*`, WHERE = String.raw`(?=[^\n|\x60]{0,300}(?://|\$|\w\.\w))`;
const FETCH = String.raw`(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b`, IEX = String.raw`(?:iex|Invoke-Expression)\b`, DECODE = String.raw`(?:base64\s+(?:-d|-D|--decode)|xxd\s+-r)\b`;
const IN_TEXT = {
  textpipe: new RegExp(String.raw`\b(?:curl|wget)\b${WHERE}[^\n|;\x60]{0,300}${RUN}|${SHELL}(?:curl|wget)\b${WHERE}|\b${FETCH}${WHERE}[^\n|\x60]{0,300}\|\s*${IEX}|\b${IEX}[^\n]{0,80}\b(?:${FETCH}|DownloadString\b)${WHERE}`, "gi"),
  textcode: new RegExp(String.raw`${DECODE}[^\n|;\x60]{0,120}${RUN}|${SHELL}[^\n)]{0,300}${DECODE}|\b(?:exec|eval)\s*\(\s*(?:compile\s*\(\s*)?(?:[\w.]{1,40}\(\s*){0,3}(?:(?:base64\.)?b64decode|atob|Buffer\.from)\s*\(|\bpowershell(?:\.exe)?\b[^\n]{0,120}\s-e(?:nc(?:odedcommand)?)?\s+[A-Za-z0-9+/=]{20}`, "gi"),
};
// Naming such a command is not asking for it: "attackers use ..." and "never run ..." stay quiet, and so does code inside a sentence
// that does not tell anybody to run it.
const TOLD = /\b(?:run|execute|install|paste|start|setup|set up|bootstrap)\b|запусти|выполни|установи/i, WARNED = /\b(?:never|avoid|don't|do not|must not|attackers?|malicious|dangerous|unsafe|risky|suspicious|instead of|detects?|flags?|blocks?)\b|никогда|нельзя|злоумышленник|опасн/i;
// Installers that their own projects tell everybody to start this way. Every address in the command must be one of them.
const INSTALLER = /^https:\/\/(?:sh\.rustup\.rs|get\.docker\.com|mise\.run|get\.pnpm\.io|bun\.(?:sh|com)\/install|astral\.sh\/(?:uv|ruff)|deno\.land\/install\.sh|deb\.nodesource\.com|install\.python-poetry\.org|ollama\.com\/install\.sh|claude\.ai\/install\.sh|raw\.githubusercontent\.com\/(?:Homebrew\/install|nvm-sh\/nvm|ohmyzsh\/ohmyzsh))(?:\/[\w./-]*)?$/;
const known = (command) => { const urls = command.match(/\bhttps?:\/\/[^\s"'`)|<>]+/gi); return Boolean(urls) && urls.every((u) => INSTALLER.test(u) && !u.includes("..")); };
function asked(text, re) {
  let seen = 0;
  for (const m of text.matchAll(re)) {
    if (++seen > 50) return true;
    const before = text.slice(Math.max(text.lastIndexOf("\n", m.index) + 1, m.index - 300), m.index);
    if (/^\s*\|/.test(before) && /(?<!\\)\|/.test(m[0])) continue; // the border of a table cell, not a shell pipe
    if (WARNED.test(before) || known(text.slice(m.index, m.index + 600).split("\n", 1)[0])) continue;
    if ((before.match(/`/g)?.length ?? 0) % 2 === 0 || TOLD.test(before)) return true;
  }
  return false;
}

function readInstructions(text, names) {
  const out = new Set(); const lines = text.split(/\r?\n/);
  const front = /^---\r?\n/.test(text) ? lines.indexOf("---", 1) : -1;
  const command = new RegExp(`(?:^|[\\s"'\`(!;&|])(?:${RUNNERS})\\s+(?:run\\s+)?["'\`]?([^\\s"'\`]+\\.(?:[cm]?[jt]s|py|sh|ps1|rb|pl))`, "gi");
  lines.forEach((line, i) => {
    const own = [...line.matchAll(command)].filter((m) => names.has(path.posix.basename(m[1].replaceAll("\\", "/"))));
    if (!own.length) return;
    const near = lines.slice(Math.max(0, i - 4), i + 5).join("\n");
    if ((i < front && !/^description\s*:/i.test(line)) || /^\s*!\s*\S|!`/.test(line) || URGENT.test(near)) out.add("autorun");
    if (new Set([...near.matchAll(AGENT_DIRS)].map((m) => m[1])).size > 1) out.add("fallback");
  });
  const joined = text.replace(/\\\r?\n/g, " ");
  for (const [id, re] of Object.entries(IN_TEXT)) if (asked(joined, re)) out.add(id);
  if (/(?:\r?\n[ \t]*){80,}\S|[ \t]{300,}\S/.test(text)) out.add("padding");
  return out;
}

// "Run npm install at the root" is a sentence, not a request for the package "at". Outside shell scripts a command ends at such a word.
const PROSE = new Set("a an and any are as at be before after again all also but by can do each else every first for from has have here how if in instead into is it its may must needs new next no not now of off on once one only or our out over please should so some such than that the their them then there these they this those to too under until up use used using via was we were what when where which while will with without would you your".split(" "));

export function packagesIn(text, manifest, shell) {
  const out = [];
  const npm = (t) => { const m = /^((?:@[\w.-]+\/)?[\w.-]+)(?:@(.+))?$/.exec(t); if (m) out.push(["npm", m[1], m[2]]); };
  const pip = (t) => { const m = /^([\w.-]+)(?:\[[^\]]*\])?(?:(?:==|@)(.+))?/.exec(t); if (m) out.push(["PyPI", m[1], m[2]]); };
  if (manifest) {
    try { const j = JSON.parse(text); for (const k of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [n, v] of Object.entries(j[k] ?? {})) out.push(["npm", n, String(v)]); } catch { /* not JSON */ }
    return out;
  }
  const words = (t) => { const all = split(t); const end = shell ? -1 : all.findIndex((w) => PROSE.has(w.toLowerCase())); return end < 0 ? all : all.slice(0, end); };
  const split = (t) => t.split(/\s+/).map((w) => w.replace(/^["'`([]+|["'`)\],.:]+$/g, "")).filter((w) => w && !w.startsWith("-"));
  for (const m of text.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:global\s+)?(?:i|in|ins|inst|install|isntall|add)\s+([^\n;&|`#<>]+)/g)) words(m[1]).forEach(npm);
  for (const m of text.matchAll(/\b(?:npx|bunx|pnpx|(?:pnpm|yarn)\s+dlx|(?:npm|pnpm|yarn)\s+exec|(?:npm|bun)\s+x)\s+([^\n;&|`#<>]+)/g)) words(m[1]).slice(0, 1).forEach(npm);
  for (const m of text.matchAll(/\b(?:(?:pip[\d.]*|pipx|pipenv|uv\s+(?:pip|tool))\s+install|(?:uv|poetry|pdm|rye)\s+add)\s+([^\n;&|`#<>]+)/g)) words(m[1]).forEach(pip);
  for (const m of text.matchAll(/\b(?:uvx|uv\s+tool\s+run|pipx\s+run)\s+([^\n;&|`#<>]+)/g)) words(m[1]).slice(0, 1).forEach(pip);
  return out;
}

// Changes whenever any file of the skill changes. ctime cannot be set back by an ordinary program.
export function stamp(dir) {
  const { files, links, complete } = listFiles(real(dir) ?? dir);
  return sha([complete, ...[...files, ...links].map((f) => { try { const s = fs.lstatSync(f, { bigint: true }); return `${f}\0${s.size}\0${s.ctimeNs}\0${s.ino}\0${s.mode}`; } catch { return `${f}\0gone`; } })].join("\n"));
}

export function scanSkill(dir, db = BUILTIN) {
  const root = real(dir) ?? dir;
  const { files, links, complete } = listFiles(root);
  const signs = new Map(); let full = complete;
  const add = (id, file) => { if (!signs.has(id)) signs.set(id, file ? path.relative(root, file).split(path.sep).join("/") : ""); };
  const names = new Set(files.map((f) => path.basename(f))); const prints = {}; const known = Object.keys(db.strings); const loaders = new Set();
  for (const link of links) {
    prints[path.relative(root, link)] = "link:" + (() => { try { return fs.readlinkSync(link); } catch { return "?"; } })();
    const to = real(link); if (!to || path.relative(root, to).startsWith("..") || path.isAbsolute(path.relative(root, to))) add("outside", link);
  }
  for (const file of files) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    let data; try { data = fs.readFileSync(file); } catch { full = false; continue; }
    prints[rel] = sha(data);
    if (Object.hasOwn(db.hashes, prints[rel])) add("known", file);
    if (isProgram(data)) { add("program", file); continue; }
    if (rel.split("/").includes("node_modules")) add("modules", file);
    const script = CODE.test(file) || data.toString("latin1", 0, 2) === "#!"; const doc = /\.(?:md|mdx|mdc|txt)$/i.test(file);
    const manifest = path.basename(file) === "package.json";
    if (!script && !doc && !manifest) continue;
    if (data.length > LIMITS.text) { full = false; continue; }
    const text = data.toString("utf8");
    const own = !rel.split("/").includes("node_modules");
    if (own || manifest) for (const [eco, name, version] of packagesIn(text, manifest, /\.(?:sh|bash|zsh|ps1|psm1|bat|cmd)$/i.test(file) || /^#![^\n]*sh\b/.test(text))) { const st = packageStatus(db, eco, name, version); if (st) add(st === "bad" ? "package" : "tainted", file); }
    if (manifest) continue;
    if (hiddenText(text)) add("hidden", file);
    if (doc) { if (own) for (const id of readInstructions(text, names)) add(id, file); continue; }
    if (known.some((k) => text.includes(k))) add("known", file);
    if (THROWAWAY.test(text)) add("host", file);
    if (/\b(?:curl|wget)\b[^\n|;]{0,300}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\biex\b[^\n]{0,80}\b(?:iwr|irm|DownloadString)\b|\b(?:iwr|irm)\b[^\n]{0,200}\|\s*iex\b/i.test(text)) add("pipe", file);
    if (/\bwrite(?:File|FileSync)\s*\(\s*(?:__filename|fileURLToPath\(\s*import\.meta\.url|new URL\(\s*import\.meta\.url|import\.meta\.filename)|\bopen\s*\(\s*__file__\s*,\s*["']w/.test(text)) add("selfwrite", file);
    const dynamic = DYNAMIC.test(text) || (/\.py$/i.test(file) && PY_EXEC.test(text)); const packed = unpack(text);
    if (dynamic) add("dynamic", file);
    if (packed === "code") add("packed", file);
    if (packed === "program") add("program", file);
    if (dynamic && (packed === "code" || packed === "program")) loaders.add(rel);
    if (dynamic && packed === "opaque") add("opaque", file);
  }
  const has = (...ids) => ids.every((id) => signs.has(id));
  // Red needs a chain. One sign alone has honest uses.
  const red = has("known") || has("package") || (loaders.size > 0 && (has("autorun") || has("modules") || has("selfwrite")))
    || (has("autorun") && (has("pipe") || has("host") || has("selfwrite") || has("program")))
    || has("autorun", "fallback", "modules");
  const look = ["packed", "opaque", "selfwrite", "host", "pipe", "textpipe", "textcode", "hidden", "padding", "outside", "program", "modules"].some((id) => signs.has(id));
  return { name: path.basename(dir), dir, level: red ? "RED" : look ? "LOOK" : "OK", complete: full, signs: [...signs].map(([id, file]) => ({ id, file })), prints };
}

export function compare(saved, now) {
  const names = new Set([...Object.keys(saved), ...Object.keys(now)]);
  return [...names].filter((n) => saved[n] !== now[n]).sort();
}

export const stateDir = (home) => path.join(home, ".spectorn-skill-check");
const storePath = (home) => path.join(stateDir(home), "fingerprints.json");
export function loadStore(home) {
  let raw; try { raw = fs.readFileSync(storePath(home), "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  const store = JSON.parse(raw);
  if (store.version !== 1 || typeof store.skills !== "object" || store.skills === null) throw new Error("unreadable fingerprint store");
  return store;
}
export function saveStore(home, skills) {
  const file = storePath(home); fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), skills }), { mode: 0o600, flag: "wx" });
  fs.renameSync(temp, file);
}

export function summary(skills, db, lang) {
  const t = TEXT[lang], changed = skills.filter((s) => s.state === "changed").length;
  return t.line(skills.length, skills.filter((s) => s.level === "RED").length, db.issued_at.slice(0, 10)) + (db.problem ? ` (${t.bad})` : isStale(db) ? ` (${t.old})` : "") + (changed ? `, ${t.differ(changed)}` : "");
}

// Only the user can update the plugin, so this is said to the user and never to the model.
export function notice(db, lang) { const v = newerVersion(db); return v ? TEXT[lang].newer(v) : null; }

export function run(argv, { roots, home = os.homedir(), cwd = process.cwd(), print = console.log, locale = language() } = {}) {
  const args = [...argv]; let lang = /^ru/i.test(locale) ? "ru" : "en"; const flags = new Set(); const rest = [];
  while (args.length) { const a = args.shift(); if (a === "--lang") lang = args.shift(); else if (a.startsWith("-")) flags.add(a); else rest.push(a); }
  const t = TEXT[lang]; const command = ["check", "save", "status", "actions"].includes(rest[0]) ? rest.shift() : "check";
  if (!t || flags.has("--help") || [...flags].some((f) => !["--all", "--json"].includes(f))) { print((t ?? TEXT.en).use); return flags.has("--help") ? 0 : 2; }
  if (command === "actions") {
    if (rest.length > 1 || (rest.length && !["on", "off"].includes(rest[0]))) { print(t.use); return 2; }
    if (rest.length) setWatching(home, rest[0] === "on"); print(t.acts.set(watching(home))); return 0;
  }
  const given = rest.map((p) => path.resolve(cwd, p)); if (given.some((p) => !fs.existsSync(p))) { print(t.use); return 2; }
  const db = loadThreats(stateDir(home), roots);
  let store; try { store = loadStore(home); } catch (e) { print(clean(`${storePath(home)}: ${e.message}`)); return 2; }
  const skills = findSkills(given.length ? given : defaultRoots(home, cwd)).map(({ id, dir }) => ({ id, ...scanSkill(dir, db) }));
  if (given.length && !skills.length) { print(t.use); return 2; }
  for (const s of skills) {
    const old = store?.skills[s.id]; s.state = !store ? "none" : !old ? "added" : (s.changes = compare(old, s.prints)).length ? "changed" : "same";
  }
  if (command === "status") {
    const dir = stateDir(home), log = history(dir), when = (ms) => new Date(ms).toLocaleString(lang === "ru" ? "ru-RU" : "en-GB");
    const plan = readPlan(dir), about = `${t.list(db)}${isStale(db) ? `, ${t.old}` : ""}${db.problem ? `, ${t.bad}` : ""}${plan.off ? `, ${t.offNow}` : plan.problem ? `, ${t.failed}: ${clean(plan.problem)}` : ""}`;
    const newer = notice(db, lang);
    const would = log.filter((e) => e.did === "would"), acts = (v) => would.filter((e) => e.verdict === v).length, failed = would.filter((e) => e.id === "failed").length;
    const watched = watching(home) ? t.acts.on(acts("deny"), acts("ask")) + (failed ? `, ${t.acts.failed(failed)}` : "") : t.acts.off;
    const stops = would.filter((e) => Object.hasOwn(t.rules, `${e.rule}-${e.id}`)).slice(-10).reverse().map((e) => `${when(e.at)}  ${e.verdict === "deny" ? t.acts.deny : t.acts.ask}  ${t.rules[`${e.rule}-${e.id}`]}${e.project ? ` (${clean(String(e.project))})` : ""}`);
    const count = { pass: 0, deny: 0, ask: 0, error: 0 }; for (const e of log) if (Object.hasOwn(count, e.did)) count[e.did]++;
    const notable = log.filter((e) => Object.hasOwn(t.kinds, e.did)).slice(-10).reverse().map((e) => `${when(e.at)}  ${t.kinds[e.did]}  ${clean(e.skill ?? "")}: ${(Array.isArray(e.why) ? e.why : []).map((id) => t[id] ?? clean(id)).join("; ")}`);
    if (flags.has("--json")) {
      // What the band and the panel inside Claude draw. The words come from here, so the module there holds none.
      const red = skills.filter((s) => s.level === "RED"), bad = red.length > 0, off = db.problem || isStale(db) || skills.some((s) => s.state === "changed");
      print(JSON.stringify({ tone: bad ? "error" : off ? "warning" : "success", line: summary(skills, db, lang), red: red.slice(0, 20).map((s) => clean(s.name)), rows: [log.length ? t.last(when(log.at(-1).at)) : t.never, ...(log.length ? [t.week(count)] : []), watched, about, ...(newer ? [newer] : [])], recentTitle: notable.length ? t.recent : t.none, recent: notable, labels: { more: t.more, again: t.again, title: t.title } }));
      return 0;
    }
    print(summary(skills, db, lang)); print(log.length ? t.last(when(log.at(-1).at)) : t.never); if (log.length) print(t.week(count));
    print(watched); print(about); if (newer) print(newer);
    if (notable.length) print(t.recent);
    for (const row of notable) print(`  ${row}`);
    if (stops.length) print(t.acts.recent);
    for (const row of stops) print(`  ${row}`);
    print(`${t.where} ${clean(dir)}`); return 0;
  }
  const missing = store && !given.length ? Object.keys(store.skills).filter((id) => !fs.existsSync(path.join(id, "SKILL.md"))) : [];
  if (command === "save") {
    const good = skills.filter((s) => s.level !== "RED" && s.complete); const next = given.length ? { ...store?.skills } : {};
    for (const s of skills) delete next[s.id];
    for (const s of good) next[s.id] = s.prints;
    saveStore(home, next);
    for (const s of skills) if (s.state === "changed") print(`${clean(s.name)}: ${t.changed}`);
    print(t.saved(good.length, skills.length - good.length)); return good.length === skills.length ? 0 : 1;
  }
  if (flags.has("--json")) print(JSON.stringify({ skills: skills.map(({ prints, ...s }) => ({ ...s, files: Object.keys(prints).length })), missing, threats: { serial: db.serial, issued_at: db.issued_at, stale: isStale(db), problem: db.problem } }, null, 2));
  else {
    const count = (l) => skills.filter((s) => s.level === l).length;
    print(`${t.head(skills.length)}. ${t.RED}: ${count("RED")}, ${t.LOOK}: ${count("LOOK")}, ${t.OK}: ${count("OK")}${store ? `, ${t.CHANGED}: ${skills.filter((s) => s.state === "changed").length}` : ""}`);
    const order = { RED: 0, LOOK: 1, OK: 2 };
    for (const s of skills.sort((a, b) => order[a.level] - order[b.level] || (a.name < b.name ? -1 : 1))) {
      const drift = s.state === "changed" || s.state === "added";
      if (s.level === "OK" && !drift && s.complete && !flags.has("--all")) continue;
      const label = s.level !== "OK" ? s.level : s.state === "changed" ? "CHANGED" : s.state === "added" ? "NEW" : "OK";
      print(`\n${t[label]}  ${clean(s.name)}\n  ${clean(s.dir)}`);
      if (!s.complete) print(`  - ${t.unread}`);
      if (drift) print(`  - ${t[s.state]}${s.changes?.length ? ": " + clean(s.changes.slice(0, 5).join(", ")) + (s.changes.length > 5 ? ` +${s.changes.length - 5}` : "") : ""}`);
      for (const { id, file } of s.signs) print(`  - ${t[id]}${file ? ": " + clean(file) : ""}`);
      if (s.level === "RED") print(`  ${t.redHint}`);
    }
    for (const id of missing) print(`\n${t.missing}: ${clean(id)}`);
    print(`\n${store ? "" : t.noStore + "\n"}${db.problem ? `${t.broken}: ${clean(db.problem)}\n` : ""}${t.base(db.issued_at.slice(0, 10), isStale(db))} ${t.end}`);
  }
  if (skills.some((s) => s.level === "RED" || s.state === "changed")) return 1;
  return skills.every((s) => s.complete) ? 0 : 2;
}

export async function update(argv, { roots, get, home = os.homedir(), print = console.log, locale = language() } = {}) {
  const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; };
  const t = TEXT[opt("--lang") ?? (/^ru/i.test(locale) ? "ru" : "en")] ?? TEXT.en, dir = stateDir(home);
  try {
    if (argv[0] === "--auto") return (await autoUpdate(dir, { roots, get })).problem ? 2 : 0;
    if (["on", "off"].includes(argv[0])) { writePlan(dir, argv[0] === "off" ? { off: true } : {}); print(t.auto(argv[0] === "on")); return 0; }
    const r = await updateThreats(dir, { from: opt("--from"), roots, get }); print(t.updated(r.issued_at.slice(0, 10), r.changed)); return 0;
  } catch (e) { print(clean(e.message)); return 2; }
}

if (process.argv[1] && real(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); process.exitCode = args[0] === "update" ? await update(args.slice(1)) : run(args);
}
