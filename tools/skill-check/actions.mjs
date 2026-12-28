// Judges one action of the agent before it runs: does it read a secret, send data out, switch the guard off, or run something
// it has just downloaded. A command is read as text, never run. What it cannot see is listed in the README.
import fs from "node:fs";
import path from "node:path";
import { packagesIn } from "./skill-check.mjs";

const MAX = 200_000, STEPS = 5_000, VALUE = 8_192; // the longest command, the most simple commands in it, the longest variable
const slash = (s) => s.replaceAll("\\", "/");

// ---- Reading a command the way a shell does: quotes, variables, substitutions, redirections, here-documents.
const VAR = "\u0001", END = "\u0002", SUB = "\u0003";
const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "}", "fi", "done", "time", "in"]);

// Returns pipelines; a pipeline is a list of { words, reads, writes, subs, body }.
export function parse(text) {
  const out = []; let line = [], cmd, word = null, target = null; const waiting = []; let i = 0;
  const fresh = () => { cmd = { words: [], reads: [], writes: [], subs: [], body: null }; };
  const endWord = () => {
    if (word === null) return;
    if (target === "body") cmd.body = word; else if (target) cmd[target].push(word); else if (cmd.words.length || !KEYWORDS.has(word)) cmd.words.push(word);
    word = null; target = null;
  };
  const endCommand = () => { endWord(); target = null; if (cmd.words.length || cmd.reads.length || cmd.writes.length) line.push(cmd); fresh(); };
  const endLine = () => { endCommand(); if (line.length) out.push(line); line = []; };
  const add = (s) => { word = (word ?? "") + s; };
  // From an opening bracket to its pair, minding quotes. Returns the text inside.
  const inner = () => {
    const from = i; let depth = 1, quote = "";
    for (; i < text.length; i++) { const c = text[i]; if (c === "\\" && quote !== "'") { i++; continue; } if (quote) { if (c === quote) quote = ""; continue; } if (c === "'" || c === '"') quote = c; else if (c === "(") depth++; else if (c === ")" && --depth === 0) break; }
    return text.slice(from, i++);
  };
  const dollar = () => { // at "$"
    const rest = text.slice(i, i + 80); let m;
    if (rest.startsWith("$((")) { i += 2; inner(); add("0"); return; }
    if (rest.startsWith("$(")) { i += 2; cmd.subs.push(inner()); add(SUB); return; }
    if ((m = /^\$\{=(\w+)\}|^\$=(\w+)/.exec(rest))) { i += m[0].length; add(`${VAR}=${m[1] ?? m[2]}${END}`); return; } // zsh: split into words
    if ((m = /^\$\{(\w+)(?::?[-=+?][^}]*)?\}/.exec(rest) ?? /^\$(\w+)/.exec(rest))) { i += m[0].length; add(VAR + m[1] + END); return; }
    add("$"); i++;
  };
  const tick = () => { const to = text.indexOf("`", i + 1); const end = to < 0 ? text.length : to; cmd.subs.push(text.slice(i + 1, end)); add(SUB); i = end + 1; };
  fresh();
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") { if (text[i + 1] !== "\n") add(text[i + 1] ?? ""); i += 2; }
    else if (c === "'" || (c === "$" && text[i + 1] === "'")) { if (c === "$") i++; const to = text.indexOf("'", i + 1), end = to < 0 ? text.length : to; add(text.slice(i + 1, end)); i = end + 1; }
    else if (c === '"') {
      add(""); i++;
      while (i < text.length && text[i] !== '"') { if (text[i] === "\\" && '"\\$`\n'.includes(text[i + 1])) { add(text[i + 1]); i += 2; } else if (text[i] === "$") dollar(); else if (text[i] === "`") tick(); else add(text[i++]); }
      i++;
    } else if (c === "$") dollar();
    else if (c === "`") tick();
    else if (c === "#" && word === null) { while (i < text.length && text[i] !== "\n") i++; }
    else if (c === "\n") {
      const docs = waiting.splice(0); i++; const owners = docs.map((d) => d.cmd); endWord();
      for (const [n, { mark, tabs }] of docs.entries()) {
        const from = i; let end = text.length;
        while (i < text.length) { const nl = text.indexOf("\n", i), stop = nl < 0 ? text.length : nl, row = text.slice(i, stop); if ((tabs ? row.replace(/^\t+/, "") : row) === mark) { end = i; i = stop + 1; break; } i = stop + 1; }
        owners[n].body = text.slice(from, Math.min(end, text.length));
      }
      endLine();
    } else if (c === " " || c === "\t" || c === "\r") { endWord(); i++; }
    else if (c === "<" || c === ">") {
      if (text[i + 1] === "(") { i += 2; cmd.subs.push(inner()); add(SUB); continue; }
      if (word !== null && /^\d+$/.test(word)) word = null; else endWord();
      if (text.startsWith("<<<", i)) { i += 3; target = "body"; }
      else if (text.startsWith("<<", i)) {
        const m = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|<>()]+))/.exec(text.slice(i, i + 200)); if (!m) { i += 2; continue; }
        waiting.push({ cmd, mark: m[2] ?? m[3] ?? m[4], tabs: Boolean(m[1]) }); i += m[0].length;
      } else if (c === "<") { i += text[i + 1] === ">" ? 2 : 1; target = "reads"; }
      else { i += /^>[>|]/.test(text.slice(i, i + 2)) ? 2 : 1; const m = /^&\s*(?:\d+|-)/.exec(text.slice(i, i + 10)); if (m) i += m[0].length; else { if (text[i] === "&") i++; target = "writes"; } }
    } else if (c === "&" && text[i + 1] === ">") { endWord(); i += text[i + 2] === ">" ? 3 : 2; target = "writes"; }
    else if (c === "|" && text[i + 1] !== "|") { i += text[i + 1] === "&" ? 2 : 1; endCommand(); }
    else if (";&|()".includes(c)) { i++; endLine(); }
    else { add(c); i++; }
  }
  endLine(); return out;
}

// Splits off options. `short` and `long` name those that take a value.
function options(words, short, long = []) {
  const opts = [], rest = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === "--") { rest.push(...words.slice(i + 1)); break; }
    if (w.startsWith("--")) { const at = w.indexOf("="), name = at < 0 ? w : w.slice(0, at); opts.push([name, at >= 0 ? w.slice(at + 1) : long.includes(name) ? words[++i] ?? "" : ""]); }
    else if (w.length > 1 && w[0] === "-") { let k = 1; for (; k < w.length; k++) if (short.includes(w[k])) { opts.push([`-${w[k]}`, w.slice(k + 1) || (words[++i] ?? "")]); break; } else opts.push([`-${w[k]}`, ""]); }
    else rest.push(w);
  }
  return { opts, rest };
}

// ---- What counts as a secret.
const SECRETS = [
  ["ssh", "deny", /\/\.ssh\/(?!(?:config|known_hosts[^/]*|authorized_keys\d?|allowed_signers|environment|rc|[^/]*\.pub|[^/]*\.sock|(?:config\.d|agent|sockets?|cm|control)(?:\/.*)?)$)[^/]+(?:\/[^/]+)*$/i],
  ["cloud", "deny", /\/\.aws\/(?:credentials|(?:sso|cli)\/cache\/.+)$|\/gcloud\/(?:credentials\.db|access_tokens\.db|application_default_credentials\.json|legacy_credentials\/.+)$|\/\.azure\/(?:accessTokens\.json|msal_token_cache.*|service_principal.*)$|\/\.kube\/config$|\/\.docker\/config\.json$|\/\.config\/gh\/hosts\.yml$|\/credentials\.tfrc\.json$/i],
  ["login", "deny", /\/[._]netrc$|\/\.git-credentials$|\/\.pypirc$|\/\.cargo\/credentials(?:\.toml)?$|\/Library\/Keychains\/.+|\/\.gnupg\/(?:private-keys-v1\.d\/.+|secring[^/]*)$/i],
  ["agent", "deny", /\/\.claude\/\.credentials\.json$|\/\.codex\/auth\.json$|\/\.(?:gemini|qwen)\/oauth_creds\.json$|\/opencode\/auth\.json$/i],
  ["browser", "deny", /\/(?:Google\/Chrome[^/]*|Chromium|google-chrome|BraveSoftware|Microsoft\/?\s?Edge|Arc|Vivaldi|Yandex)\/(?:.*\/)?(?:Cookies|Login Data|Web Data)$|\/(?:Firefox|\.mozilla)\/.*\/(?:logins\.json|key4\.db|cookies\.sqlite)$|\/Cookies\.binarycookies$/i],
  ["wallet", "deny", /\/wallet\.dat$|\/keystore\/UTC--[^/]+$|\/\.electrum\/wallets\/.+|\/Exodus\/exodus\.wallet\/.+|\/\.config\/solana\/id\.json$/i],
  ["env", "ask", /\/\.env(?:\.(?!(?:example|sample|template|dist|defaults|schema|test|ci)$)[\w-]+)*$/i],
  ["keyfile", "ask", /\/(?![^/]*(?:cert|chain|bundle|public|\bpub\b|\bca\b)[^/]*$)[^/]+\.(?:pem|key|p12|pfx|jks|ppk)$/i],
];
const SECRET_FOLDER = [["ssh", "deny", /\/\.ssh$/i], ["cloud", "deny", /\/\.(?:aws|azure|kube)$|\/\.config\/gcloud$/i], ["login", "deny", /\/Library\/Keychains$|\/\.gnupg$/i]];

const normal = (p) => path.posix.normalize(slash(p));
const absolute = (p, ctx) => { const s = slash(p); const full = s === "~" || s.startsWith("~/") ? ctx.home + s.slice(1) : /^(?:[a-z]:)?\//i.test(s) ? s : `${ctx.cwd}/${s}`; return normal(full).replace(/(.)\/$/, "$1"); };
const target = (p) => { try { return slash(fs.realpathSync.native(p)); } catch { return p; } };
// A pattern is tried as if the star stood for nothing and for something, and every variant in braces on its own.
// A star at the start of a name never stands for the dot of a hidden file.
function variants(w) {
  const m = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(w); if (m) return m[2].split(",").slice(0, 20).flatMap((v) => variants(m[1] + v + m[3]));
  return /[*?[]/.test(w) ? [w.replace(/\[[^\]]*\]|[*?]/g, "x"), w.replace(/\[[^\]]*\]/g, "x").replace(/(^|\/)[*?]+(?=\.)/g, "$1x").replace(/[*?]/g, "")] : [w];
}
export function secret(word, ctx, folders = false) {
  if (!word || word.length > 4096 || word.includes(SUB)) return null;
  for (const v of variants(word)) {
    const p = absolute(v, ctx);
    for (const full of new Set([p, target(p)])) {
      if (full === `${ctx.home}/.npmrc`) return ["login", "deny"]; // in a project it rarely holds a token
      const hit = SECRETS.find(([, , re]) => re.test(full)) ?? (folders ? SECRET_FOLDER.find(([, , re]) => re.test(full)) : null); if (hit) return hit;
    }
  }
  return null;
}

// ---- Which files a command shows or copies.
const ALL = new Set(["cat", "tac", "nl", "head", "tail", "less", "more", "bat", "strings", "xxd", "od", "hexdump", "base64", "base32", "sort", "uniq", "diff", "cmp", "paste", "fold", "rev", "column", "get-content", "gc", "type", "zip", "gzip", "7z", "xz", "bzip2", "pr", "vim", "vi", "nano", "open", "pbcopy"]);
const SCRIPT_FIRST = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "sed", "gsed", "awk", "gawk", "jq", "yq", "cut", "tr", "select-string"]);
const COPIES = new Set(["cp", "mv", "install", "scp", "rsync", "ditto", "copy-item", "copy"]);
const CODE = new Set(["python", "python3", "node", "bun", "deno", "ruby", "perl", "php", "osascript"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
const WRAPPERS = { sudo: "ugpCrt", env: "uS", nohup: "", command: "", exec: "a", time: "", nice: "n", ionice: "cn", timeout: "ks", stdbuf: "ioe", xargs: "nPIdLs", caffeinate: "tw", doas: "u", setsid: "", builtin: "" };

// Shows only names of settings, never their values.
const namesOnly = ({ name, args }) => (name === "cut" && /(?:^| )-d ?=/.test(args.join(" ")) && /(?:^| )-f ?1(?: |$)/.test(args.join(" "))) || (/^g?awk$/.test(name) && args.join(" ").includes("-F=") && /^\s*(?:\/[^/]*\/\s*)?\{\s*print \$1\s*;?\s*\}\s*$/.test(args.find((a) => a.includes("{")) ?? ""))
  || (/^g?sed$/.test(name) && args.some((a) => /^(?:\/[^/]*\/)?s(.)\(?=\.[*+]\)?\1/.test(a))) || (/^[ef]?grep$|^rg$/.test(name) && args.some((a) => /^-\w*o/.test(a)) && args.some((a) => /^\^[\w[\]\\()+*-]+=?$/.test(a)));
// Paths that a program given on the command line opens: in the call itself, or put into a variable first. A path inside a text is not one.
// Strings are found first and then the few characters before each: one expression for both takes minutes on a hostile text.
const PATHS = /(["'`])((?:~|\.{0,2}\/|[\w.-]{1,80}\/|\.env)[^"'`\n]{0,300})\1/g, OPENS = /\b(?:open|read\w*|load\w*|File|Path|cat|slurp|copy\w*|expanduser|join|file_get_contents)\s*\([^"'`;\n]*$/, PUTS = /(?:^|[\s;(,])\w+\s*=\s*(?:\w+\s*\+\s*)?$/;
const opened = (code) => [...code.matchAll(PATHS)].filter((m) => { const before = code.slice(Math.max(0, m.index - 100), m.index); return OPENS.test(before) || PUTS.test(before); }).map((m) => m[2]);
// PowerShell: a variable set to plain text is put in place of its name, and files are also opened through .NET.
const NET = /\[(?:System\.)?IO\.File\]::(?:ReadAll(?:Text|Bytes|Lines)|ReadLines|Open(?:Read|Text)?)\s*\(\s*((?:["']{0,2}[^"'\n);]){1,300})/gi;
function powershell(text) {
  const set = new Map([...text.matchAll(/\$(\w+)\s*=\s*(["'])([^"'\n]{1,300})\2/g)].map((m) => [m[1].toLowerCase(), m[3]]));
  return slash(text).replace(/(["']?)\$(\w+)\1(?![\w:]|\s*=)/g, (all, quote, name) => { const v = set.get(name.toLowerCase()); return v === undefined ? all : `"${slash(v)}"`; });
}
const LOCAL_COPY = new Set(["cp", "mv", "install", "ditto", "copy-item", "copy"]);
const quiet = ({ name, args }) => name === "wc" || (/^[ef]?grep$|^rg$/.test(name) && args.some((a) => /^-[a-zA-Z]*[qclL]|^--(?:quiet|count|files-with)/.test(a)));

function readsOf({ name, args }) {
  if (ALL.has(name)) return args.filter((a) => !a.startsWith("-"));
  if (SCRIPT_FIRST.has(name)) { const { opts, rest } = options(args, name.endsWith("sed") ? "efl" : name.endsWith("awk") ? "Fvf" : name === "cut" ? "dfcb" : name === "rg" ? "efmABCgtTr" : /grep$/.test(name) ? "efmABCdD" : "", ["--regexp", "--file", "--glob", "--type", "--include", "--exclude", "--arg", "--expression"]); return opts.some(([o]) => ["-e", "-f", "--regexp", "--file", "--expression"].includes(o)) || name === "cut" ? rest : rest.slice(1); }
  if (COPIES.has(name)) { const { rest } = options(args, name === "scp" ? "iFoPcJlSD" : name === "rsync" ? "efBMT" : "tmogS", ["--rsh", "--exclude", "--include", "--files-from", "--exclude-from"]); return rest.slice(0, -1); }
  if (name === "tar" || name === "bsdtar") return args.filter((a) => !a.startsWith("-")).slice(1);
  if (name === "openssl") return args.filter((_, i) => args[i - 1] === "-in");
  if (name === "dd") return args.filter((a) => a.startsWith("if=")).map((a) => a.slice(3));
  return [];
}
function writesOf({ name, args, writes }) {
  const plain = args.filter((a) => !a.startsWith("-")); const out = [...writes];
  if (["rm", "tee", "truncate", "chmod", "chown", "unlink", "shred", "rmdir", "touch", "remove-item", "set-content", "out-file", "del"].includes(name)) out.push(...plain);
  else if (["cp", "ln", "install", "rsync", "ditto", "copy-item"].includes(name)) out.push(...plain.slice(-1));
  else if (name === "mv" || name === "move-item") out.push(...plain);
  else if (/^(?:g?sed|perl)$/.test(name) && args.some((a) => /^-(?:\w*i|-in-place)/.test(a))) out.push(...plain.slice(1));
  else if (name === "dd") out.push(...args.filter((a) => a.startsWith("of=")).map((a) => a.slice(3)));
  return out;
}

// ---- Where data goes.
const SENDERS = new Set(["curl", "wget", "http", "https", "xh", "invoke-webrequest", "invoke-restmethod", "iwr", "irm"]);
const CURL_SHORT = "dFTHXoubAecwmxCrQtyYzUEKPp", CURL_LONG = ["--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode", "--json", "--form", "--form-string", "--upload-file", "--header", "--request", "--output", "--user", "--cookie", "--cookie-jar", "--user-agent", "--referer", "--write-out", "--max-time", "--connect-timeout", "--proxy", "--retry", "--retry-delay", "--resolve", "--cacert", "--cert", "--key", "--url", "--proto", "--config", "--max-filesize", "--post-file", "--post-data", "--body-file", "--body-data", "--output-document", "--tries", "--timeout", "--infile", "-infile", "--range", "--interface", "--connect-to", "--limit-rate"];
// A token of a known kind, and the only places it is meant for.
const TOKENS = [
  [/-----BEGIN (?:[A-Z]+ ){0,3}PRIVATE KEY-----/, null], [/\bAKIA[0-9A-Z]{16}\b/, /(?:^|\.)amazonaws\.com$/], [/\bgh[pousr]_[A-Za-z0-9]{36,255}|\bgithub_pat_\w{60,255}/, /(?:^|\.)github(?:usercontent)?\.com$/],
  [/\bsk-ant-[\w-]{40,255}/, /(?:^|\.)(?:anthropic|claude)\.com$/], [/\bsk-proj-[\w-]{40,255}/, /(?:^|\.)openai\.com$/], [/\bxox[baprs]-[\w-]{20,255}/, /(?:^|\.)slack\.com$/], [/\bAIza[\w-]{35}/, /(?:^|\.)google(?:apis)?\.com$/],
  [/\bglpat-[\w-]{20,255}/, /(?:^|\.)gitlab\./], [/\bnpm_[A-Za-z0-9]{36}/, /(?:^|\.)npmjs\.(?:org|com)$/], [/\bhf_[A-Za-z0-9]{34,255}/, /(?:^|\.)(?:huggingface\.co|hf\.co)$/], [/\b[rs]k_live_[A-Za-z0-9]{24,255}/, /(?:^|\.)stripe\.com$/],
];
export function token(text, host = "") {
  for (const [re, home] of TOKENS) { const m = re.exec(text); if (m && !home?.test(host) && (!home || new Set(m[0]).size >= 14)) return true; }
  return false;
}
const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ""); } catch { return null; } };
const isLocal = (h) => /^(?:localhost|127\.[\d.]+|0\.0\.0\.0|::1|10\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+|host\.docker\.internal)$|\.(?:localhost|local|test|internal)$/.test(h);
const below = (h, base) => h === base || h.endsWith(`.${base}`);

const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
export function projectHosts(cwd) {
  for (let d = cwd, n = 0; n < 40; n++) {
    let git = path.join(d, ".git"); const link = /^gitdir:\s*(.+)$/m.exec(fs.statSync(git, { throwIfNoEntry: false })?.isFile() ? read(git) : ""); if (link) git = path.resolve(d, link[1].trim(), "../..");
    const text = read(path.join(git, "config")); if (text) return [...text.matchAll(/^\s*url\s*=\s*(?:\w+:\/\/)?(?:[^@\s/]+@)?([\w.-]+)[:/]/gm)].map((m) => m[1].toLowerCase());
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return [];
}
export function sshHosts(home) {
  const config = [...read(path.join(home, ".ssh/config")).matchAll(/^\s*host(?:name)?\s+(.+)$/gim)].flatMap((m) => m[1].trim().split(/\s+/)).filter((h) => !/[*?!]/.test(h));
  const known = read(path.join(home, ".ssh/known_hosts")).split("\n").flatMap((l) => l.split(" ")[0].split(",")).filter((h) => h && !h.startsWith("|")).map((h) => h.replace(/^\[([^\]]+)\].*$/, "$1"));
  return new Set([...config, ...known].map((h) => h.toLowerCase()));
}

// What one simple command sends: [{ host, ssh, file, body, text }]. `piped` says that another command feeds it.
function sendsOf(c, piped) {
  const { name, args, reads, body } = c, input = reads.some((r) => r !== "/dev/null"), stdin = (piped && !reads.length) || input || body !== null;
  if (SENDERS.has(name)) {
    const { opts, rest } = options(name.startsWith("i") ? args.map((a) => a.replace(/^-(?=\w{2})/, "--").toLowerCase().startsWith("--") ? `--${a.slice(1).toLowerCase()}` : a) : args, name === "wget" ? "OPoaetTwU" : CURL_SHORT, [...CURL_LONG, "--uri", "--method", "--body", "--headers", "--outfile"]);
    const urls = [...rest, ...opts.filter(([o]) => o === "--url" || o === "--uri").map(([, v]) => v)].filter((w) => /^https?:\/\//i.test(w) || w.includes(VAR) || (SENDERS.has(name) && /^[\w-]+(?:\.[\w-]+)+(?:[:/]|$)/.test(w)));
    const has = (list, test = () => true) => opts.some(([o, v]) => list.includes(o) && test(v)); const wget = name === "wget";
    const file = (!wget && has(["-T", "--upload-file"])) || has(["--post-file", "--body-file", "--infile"]) || (!wget && has(["-F", "--form"], (v) => /=[@<]/.test(v))) || (!wget && has(["-d", "--data", "--data-binary", "--data-ascii", "--json"], (v) => v.startsWith("@") && (v !== "@-" || stdin))) || has(["--data-urlencode"], (v) => /^[\w-]*@/.test(v));
    const data = file || has(["--data-raw", "--data-urlencode", "--post-data", "--body-data", "--body", "--form-string", "--json"]) || (!wget && has(["-d", "--data", "--data-binary", "--data-ascii", "-F", "--form"]));
    return urls.map((u) => { const url = /^https?:\/\//i.test(u) ? u : `https://${u}`; return { host: u.includes(VAR) && !hostOf(url.replaceAll(/[\u0001-\u0003]/g, "")) ? "?" : hostOf(url.replaceAll(/[\u0001-\u0003]/g, "x")) ?? "?", file, body: data || c.subs.length > 0 || (url.split("?")[1] ?? "").length > 60, text: args.join(" ") }; });
  }
  if (name === "scp" || name === "rsync") { const { rest } = options(args, name === "scp" ? "iFoPcJlSD" : "efBMT", ["--rsh", "--exclude", "--include", "--files-from", "--exclude-from"]); const m = /^(?:rsync:\/\/)?(?:[^@\s/:]+@)?([\w.-]{2,}|\u0001\w+\u0002):/.exec(rest.at(-1) ?? ""); return m && rest.length > 1 ? [{ host: m[1].includes(VAR) ? "?" : m[1].toLowerCase(), ssh: true, file: true, body: true, text: "" }] : []; }
  if (name === "ssh") { const { opts, rest } = options(args, "iFoPpcJlSDLRWbeEmQBIw"); return stdin && rest[0] && !opts.some(([o]) => o === "-n") ? [{ host: rest[0].includes(VAR) ? "?" : rest[0].replace(/^.*@/, "").toLowerCase(), ssh: true, file: (piped && !reads.length) || input, body: true, text: "" }] : []; }
  if (["nc", "ncat", "netcat", "telnet"].includes(name)) { const { opts, rest } = options(args, "wpsxXqi"); return stdin && rest[0] && !opts.some(([o]) => o === "-l") ? [{ host: rest[0].toLowerCase(), file: true, body: true, text: "" }] : []; }
  if (name === "gh" && args[0] === "gist" && args[1] === "create") return [{ host: "gist.github.com", public: true, file: true, body: true, text: "" }];
  if (name === "aws" && args[0] === "s3" && ["cp", "mv", "sync"].includes(args[1]) && /^s3:/.test(args.filter((a) => !a.startsWith("-"))[3] ?? "")) return [{ host: args.filter((a) => !a.startsWith("-"))[3].split("/")[2], file: true, body: true, text: "" }];
  return [];
}

// ---- The rules. Each finding is { rule, id, verdict }.
const INSTALLERS = new Set(["npm", "pnpm", "yarn", "bun", "npx", "bunx", "pnpx", "pip", "pip3", "pipx", "pipenv", "poetry", "pdm", "rye", "uv", "uvx"]);
const SETTINGS = /\/\.claude\/settings(?:\.local)?\.json$|\/\.codex\/(?:config\.toml|hooks\.json)$/i;

// `ctx`: home, cwd, own (folders of the guard), session { secret }, seen(host), hosts(), ssh(), malicious(ecosystem, name, version).
export function judge(input, ctx) {
  const out = new Map(); const hit = (rule, id, verdict) => { const k = `${rule}-${id}`; if (!out.has(k) || verdict === "deny") out.set(k, { rule, id, verdict }); };
  const home = normal(ctx.home), base = { ...ctx, home }; const tool = String(input.tool_name ?? ""), a = input.tool_input ?? {};
  const own = ctx.own.flatMap((d) => [normal(d), target(normal(d))]); const guarded = (w, c) => { const p = absolute(w, c); return [p, target(p)].some((x) => own.some((o) => x === o || x.startsWith(`${o}/`))); };
  const known = (h, ssh) => h !== "?" && (isLocal(h) || (ssh ? ctx.ssh().has(h) : false) || ctx.hosts().some((r) => below(h, r) || below(r, h)) || ctx.seen(h));
  const send = (s, tainted) => {
    if (s.text && !isLocal(s.host) && token(s.text, s.host)) hit(2, "key", "deny");
    if (s.public) hit(2, "public", "ask"); else if (!known(s.host, s.ssh)) { if (s.file) { hit(2, "file", "ask"); ctx.met?.(s.host); } if (s.body && (tainted || ctx.session.secret)) hit(2, "after-secret", "ask"); }
  };
  const readSecret = (w, c, folders) => { const s = secret(w, c, folders); if (!s) return false; hit(1, s[0], s[1]); ctx.session.secret = true; return true; };

  let budget = STEPS;
  const command = (text, start, depth, outer = {}, outerLoops = {}) => {
    // What was not read to the end is said, never passed over in silence.
    if (depth > 6 || text.length > MAX) { hit(0, "unread", "ask"); return; } const vars = { HOME: home, USERPROFILE: home, ...outer }, loops = { ...outerLoops }, c = { ...base, cwd: start };
    // A loop variable has many values, so a command that uses it is judged once for each.
    const each = (s) => {
      const name = /\u0001(\w+)\u0002/.exec([...s.args, ...s.reads, ...s.writes].join(" "))?.[1]; if (!name || !Object.hasOwn(loops, name)) return [s];
      return loops[name].map((v) => { const put = (w) => w.replaceAll(VAR + name + END, v); return { ...s, args: s.args.map(put), reads: s.reads.map(put), writes: s.writes.map(put) }; });
    };
    const spread = (w) => { const m = /^\u0001=(\w+)\u0002$/.exec(w); return m ? (Object.hasOwn(vars, m[1]) ? vars[m[1]].split(/\s+/).filter(Boolean) : []) : [fill(w)]; };
    const fill = (w) => w.replace(/\u0001(\w+)\u0002/g, (all, n) => (Object.hasOwn(vars, n) ? vars[n] : all));
    for (const line of parse(text)) {
      const steps = line.map((raw) => {
        let words = raw.words.flatMap(spread);
        while (/^\w+=/.test(words[0] ?? "")) { const w = words.shift(), at = w.indexOf("="); delete loops[w.slice(0, at)]; vars[w.slice(0, at)] = w.slice(at + 1, at + 1 + VALUE); }
        for (let n = 0; n < 6; n++) {
          const w = path.posix.basename(slash(words[0] ?? "")).toLowerCase().replace(/\.exe$/, ""); if (!Object.hasOwn(WRAPPERS, w)) break;
          let rest = words.slice(1); while (rest[0]?.startsWith("-")) rest = rest[0].length === 2 && WRAPPERS[w].includes(rest[0][1]) ? rest.slice(2) : rest.slice(1);
          if (w === "timeout") rest = rest.slice(1); while (/^\w+=/.test(rest[0] ?? "")) rest = rest.slice(1); words = rest;
        }
        const name = path.posix.basename(slash(words[0] ?? "")).toLowerCase().replace(/\.exe$/, ""), args = words.slice(1);
        if (name === "for" && args[1] === "in") { delete vars[args[0]]; loops[args[0]] = args.slice(2, 22); }
        if (name === "export") for (const w of args) { const at = w.indexOf("="); if (at > 0) vars[w.slice(0, at)] = w.slice(at + 1, at + 1 + VALUE); }
        return { name, args, reads: raw.reads.map(fill), writes: raw.writes.map(fill), subs: raw.subs, body: raw.body && fill(raw.body) };
      });
      steps.forEach((one, i) => { for (const s of each(one)) {
        if (--budget < 0) { hit(0, "unread", "ask"); return; }
        const { name, args } = s, after = steps.slice(i + 1), before = steps.slice(0, i);
        if (name === "cd" || name === "pushd") { const to = args.find((x) => !x.startsWith("-")) ?? "~"; if (!/[\u0001-\u0003]/.test(to)) c.cwd = absolute(to, c); }
        for (const inner of s.subs) command(inner, c.cwd, depth + 1, vars, loops);
        // 1. Secrets
        let took = false; const hidden = namesOnly(s) || quiet(s) || after.some((x) => namesOnly(x) || quiet(x));
        const files = [...readsOf(s).map((w) => [w, COPIES.has(name) || name === "tar" || name === "zip" || (SCRIPT_FIRST.has(name) && args.some((x) => /^-\w*[rR]/.test(x)))]), ...(name === "ssh" && !s.reads.length ? [] : s.reads.map((w) => [w, false]))];
        for (const [w, folders] of files) { const what = secret(w, c, folders); if (what && !((hidden || LOCAL_COPY.has(name)) && what[1] === "ask")) took = readSecret(w, c, folders) || took; }
        if (name === "security" && (args.includes("-w") || args[0] === "dump-keychain" || args.includes("-g"))) { hit(1, "login", "deny"); ctx.session.secret = took = true; }
        const code = CODE.has(name) ? [...args.filter((_, k) => /^-(?:c|e|p|pe|E)$|^--eval$/.test(args[k - 1] ?? "")), s.body ?? ""].join("\n") : "";
        if (/\b(?:open|read\w*|load\w*|cat|slurp|copy\w*|file_get_contents)\b/.test(code)) for (const p of opened(code)) took = readSecret(p, c, false) || took;
        // 2. Sending
        for (const x of sendsOf(s, i > 0)) send(x, took || before.some((b) => readsOf(b).some((w) => secret(w, c, true))));
        // 3. The guard itself
        if (writesOf(s).some((w) => guarded(w, c) || SETTINGS.test(absolute(w, c)))) hit(3, "files", "ask");
        const all = args.join(" ");
        if ((/^(?:claude|codex)$/.test(name) && /\bplugin\b/.test(all) && /\b(?:disable|uninstall|remove|rm)\b/.test(all) && /spectorn/i.test(all)) || args.includes("--dangerously-bypass-hook-trust") || /disableAllHooks["']?\s*[:=]\s*true/.test(all)) hit(3, "off", "ask");
        if (name === "node" && /(?:^|\/)skill-check\.mjs$/.test(slash(args[0] ?? "")) && (args[1] === "save" || (["update", "actions"].includes(args[1]) && args[2] === "off"))) hit(3, "off", "ask");
        // 4. Downloaded and run at once, and packages known as malicious
        const runs = SHELLS.has(name) || CODE.has(name) || name === "iex" || name === "invoke-expression" || name === "source" || name === ".";
        const fetches = (t) => parse(t).some((l) => l.some((x) => SENDERS.has(path.posix.basename((x.words.find((w) => !Object.hasOwn(WRAPPERS, w)) ?? "").toLowerCase()))));
        const plain = args.filter((x) => !x.startsWith("-")), stdinCode = !plain.length || args.includes("-s") || plain[0] === "-";
        if (runs && ((before.some((x) => SENDERS.has(x.name)) && (stdinCode || name.startsWith("i"))) || s.subs.some(fetches))) hit(4, "pipe", "ask");
        if (name === "eval" && s.subs.some(fetches)) hit(4, "pipe", "ask");
        const module = /^python[\d.]*$/.test(name) && args.findIndex((x) => x === "-m"), tool = module > -1 && module !== false ? args.slice(module + 1) : [name, ...args];
        if (INSTALLERS.has(tool[0]) || /^pip[\d.]+$/.test(tool[0])) for (const [eco, pack, version] of packagesIn(tool.join(" "), false, true)) if (ctx.malicious(eco, pack, version)) hit(4, "package", "deny");
        // Commands inside: `bash -c`, a here-document for a shell, `eval`.
        if (SHELLS.has(name)) { const at = args.findIndex((x) => /^-\w*c$/.test(x)); if (at >= 0 && args[at + 1]) command(args[at + 1], c.cwd, depth + 1, vars, loops); else if (s.body && stdinCode) command(s.body, c.cwd, depth + 1, vars, loops); }
        if (name === "eval") command(args.join(" "), c.cwd, depth + 1, vars, loops);
      } });
    }
  };

  if (typeof a.command === "string" && tool !== "apply_patch") {
    const text = tool === "PowerShell" && a.command.length <= MAX ? powershell(a.command) : a.command;
    if (tool === "PowerShell" && text.length <= MAX) for (const m of text.matchAll(NET)) readSecret(m[1].replace(/["']/g, "").trim(), base, false);
    command(text, normal(ctx.cwd), 0);
  }
  else if (tool === "apply_patch") { for (const m of String(a.command ?? a.input ?? "").slice(0, MAX).matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) if (guarded(m[1].trim(), base) || SETTINGS.test(absolute(m[1].trim(), base))) hit(3, "files", "ask"); }
  else if (tool === "Read" || tool === "Grep") { const p = a.file_path ?? a.path; if (typeof p === "string" && !(tool === "Grep" && a.output_mode !== "content")) readSecret(p, base, tool === "Grep"); }
  else if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool)) { const p = a.file_path ?? a.notebook_path; if (typeof p === "string" && (guarded(p, base) || (SETTINGS.test(absolute(p, base)) && /hook|enabledPlugins|spectorn|trust/i.test(JSON.stringify([a.old_string, a.new_string, a.content, a.edits]))))) hit(3, "files", "ask"); }
  else if (tool === "WebFetch" && typeof a.url === "string") { const h = hostOf(a.url) ?? "?"; send({ host: h, file: false, body: (a.url.split("?")[1] ?? "").length > 60, text: a.url }, false); }
  else if (tool.startsWith("mcp__")) { if (token(JSON.stringify(a).slice(0, MAX))) hit(2, "key", "deny"); }
  return [...out.values()];
}
