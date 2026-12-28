#!/usr/bin/env node
// Maintainer's tool: keys, and the daily build of the threat list from OpenSSF records. Users never run it.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
import { BUILTIN, DOMAIN, KEY_DOMAIN, ROOT_KEYS, VERSION, newerVersion, openDatabase } from "../threats.mjs";

const DAY = 86_400_000;
const signature = (message, key) => sign(null, Buffer.from(message), key).toString("base64");
const pem = (key) => key.export({ type: "spki", format: "pem" });
// The root key vouches for a working key: its number, its term and nothing else.
export function certify(rootKey, publicKey, number, days, now = Date.now()) {
  const key = JSON.stringify({ format: 1, number, public_key: pem(publicKey), not_before: new Date(now - DAY).toISOString(), not_after: new Date(now + days * DAY).toISOString() });
  return { key, key_signature: signature(KEY_DOMAIN + key, rootKey) };
}
export function signDatabase(db, workKey, certificate) {
  const data = zlib.gzipSync(JSON.stringify(db), { level: 9 }).toString("base64");
  return JSON.stringify({ ...certificate, data, signature: signature(DOMAIN + data, workKey) });
}

// Well known packages. A feed that calls every version of one of them malicious is broken or poisoned.
const FAMOUS = {
  npm: ["react", "react-dom", "lodash", "express", "axios", "chalk", "debug", "typescript", "next", "vue", "vite", "webpack", "eslint", "prettier", "commander", "semver", "uuid", "zod", "ws", "dotenv", "@types/node", "@anthropic-ai/sdk", "openai", "playwright", "tsx"],
  PyPI: ["requests", "numpy", "pandas", "urllib3", "certifi", "setuptools", "pip", "boto3", "pydantic", "fastapi", "flask", "django", "pytest", "openai", "anthropic", "torch", "cryptography", "pyyaml", "click", "rich"],
};
const FLOOR = { npm: 200_000, PyPI: 10_000 };
export function objections(packages, previous) {
  const out = [];
  for (const eco of ["npm", "PyPI"]) {
    const count = Object.keys(packages[eco] ?? {}).length, before = previous ? Object.keys(previous.packages[eco]).length : 0;
    if (count < FLOOR[eco]) out.push(`${eco}: only ${count} names`);
    if (before && (count < before * 0.98 || count > before * 1.1)) out.push(`${eco}: ${before} names became ${count}`);
    for (const name of FAMOUS[eco]) if (packages[eco]?.[name] === 1) out.push(`${eco}: every version of ${name} is listed`);
  }
  return out;
}

// Reads a passphrase from the terminal without showing it.
function secret(question) {
  if (!process.stdin.isTTY) throw new Error("the root key needs a person at the terminal");
  process.stdin.setRawMode(true); process.stdin.resume(); process.stderr.write(question);
  return new Promise((resolve, reject) => {
    const typed = []; const done = (act) => { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off("data", read); process.stderr.write("\n"); act(); };
    const read = (chunk) => { for (const c of chunk.toString("utf8")) { if (c === "\r" || c === "\n") return done(() => resolve(typed.join(""))); if (c === "\u0003") return done(() => reject(new Error("stopped"))); if (c === "\u007f") typed.pop(); else typed.push(c); } };
    process.stdin.on("data", read);
  });
}

const usage = `db.mjs root <new root key file>                                  create the root key, print its public half
db.mjs work <root key file> <number> <days> <new folder>        issue a working key: private.pem and certificate.json
db.mjs check <packages.json> [previous threats.json]            refuse a feed that shrank, exploded or lists famous packages
db.mjs build <packages.json> <output>                           sign with THREATS_KEY and THREATS_CERTIFICATE`;
async function main([command, ...a]) {
  if (command === "root" && a.length === 1) {
    if (fs.existsSync(a[0])) throw new Error("this file already exists, it is left as it is");
    const phrase = await secret("Passphrase for the root key: "); if (phrase.length < 12) throw new Error("use at least 12 characters");
    if (await secret("Once more: ") !== phrase) throw new Error("the two passphrases differ");
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    fs.writeFileSync(a[0], privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: phrase }), { mode: 0o600, flag: "wx" });
    console.log(pem(publicKey).trim());
  } else if (command === "work" && a.length === 4) {
    const number = Number(a[1]), days = Number(a[2]);
    if (!Number.isSafeInteger(number) || number < 1 || !(days >= 1 && days <= 120)) throw new Error("the number starts at 1, the term is 1 to 120 days");
    const root = createPrivateKey({ key: fs.readFileSync(a[0]), passphrase: await secret("Passphrase of the root key: ") });
    if (!ROOT_KEYS.some((k) => createPublicKey(k).equals(createPublicKey(root)))) throw new Error("this is not a root key the plugin trusts");
    const { privateKey, publicKey } = generateKeyPairSync("ed25519"); fs.mkdirSync(a[3], { mode: 0o700 });
    fs.writeFileSync(`${a[3]}/private.pem`, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
    fs.writeFileSync(`${a[3]}/certificate.json`, JSON.stringify(certify(root, publicKey, number, days)), { mode: 0o600, flag: "wx" });
    console.log(`working key ${number}, valid for ${days} days`);
  } else if (command === "check" && [1, 2].includes(a.length)) {
    const bad = objections(JSON.parse(fs.readFileSync(a[0], "utf8")), a[1] && openDatabase(fs.readFileSync(a[1])));
    if (bad.length) throw new Error(`the feed looks wrong:\n${bad.join("\n")}`);
    console.log("the feed looks normal");
  } else if (command === "build" && a.length === 2) {
    const now = new Date(), text = signDatabase({ format: 1, serial: Math.floor(now / 1000), issued_at: now.toISOString(), plugin: VERSION, hashes: BUILTIN.hashes, strings: BUILTIN.strings,
      sources: ["OpenSSF malicious-packages, Apache-2.0", "JFrog Security Research, published indicators"], packages: JSON.parse(fs.readFileSync(a[0], "utf8")) }, createPrivateKey(process.env.THREATS_KEY), JSON.parse(process.env.THREATS_CERTIFICATE));
    const db = openDatabase(Buffer.from(text)); if (!newerVersion(db, "0.0.0")) throw new Error("the list does not name the version of the plugin");
    fs.writeFileSync(a[1], text);
    console.log(`serial ${db.serial}, ${text.length} bytes, plugin ${db.plugin}, key ${db.key} until ${db.key_until}`);
    // Read by the last step of the workflow, after the list is out: a failed run is what reminds the maintainer.
    if (Date.parse(db.key_until) - now < 14 * DAY) { console.log("::warning::the working key ends in less than 14 days"); fs.writeFileSync(`${a[1]}.key-ends-soon`, db.key_until); }
  } else { console.error(usage); process.exitCode = 2; }
}
if (process.argv[1]?.endsWith("db.mjs")) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
