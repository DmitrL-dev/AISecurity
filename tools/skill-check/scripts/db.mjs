#!/usr/bin/env node
// Owner's tool: create a key, build the database from OpenSSF records, sign it. Not part of what users run.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
import { BUILTIN, DOMAIN, openDatabase } from "../threats.mjs";

export function signDatabase(db, privateKey) {
  const data = zlib.gzipSync(JSON.stringify(db), { level: 9 }).toString("base64");
  return JSON.stringify({ data, signature: sign(null, Buffer.from(DOMAIN + data), privateKey).toString("base64") });
}
const usage = "db.mjs keygen <private key file> | db.mjs build <packages.json> <private key file> <serial> <output>";
if (process.argv[1]?.endsWith("db.mjs")) {
  const [command, ...a] = process.argv.slice(2);
  if (command === "keygen" && a.length === 1) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    fs.writeFileSync(a[0], privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
    console.log(publicKey.export({ type: "spki", format: "pem" }));
  } else if (command === "build" && a.length === 4) {
    const key = createPrivateKey(fs.readFileSync(a[1]));
    const text = signDatabase({ format: 1, serial: Number(a[2]), issued_at: new Date().toISOString(), hashes: BUILTIN.hashes, strings: BUILTIN.strings,
      sources: ["OpenSSF malicious-packages, Apache-2.0", "JFrog Security Research, published indicators"], packages: JSON.parse(fs.readFileSync(a[0], "utf8")) }, key);
    openDatabase(Buffer.from(text), [createPublicKey(key).export({ type: "spki", format: "pem" })]);
    fs.writeFileSync(a[3], text); console.log(`serial ${a[2]}, ${text.length} bytes`);
  } else { console.error(usage); process.exitCode = 2; }
}
