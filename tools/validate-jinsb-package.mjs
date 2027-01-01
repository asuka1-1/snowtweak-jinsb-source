#!/usr/bin/env node
import { readFileSync } from "node:fs";
import vm from "node:vm";

const [manifestPath, indexPath, metadataPath] = process.argv.slice(2);
if (!manifestPath || !indexPath || !metadataPath) {
  console.error("Usage: node tools/validate-jinsb-package.mjs <package.json> <repo.json> <source-metadata.json>");
  process.exit(2);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const manifest = readJson(manifestPath);
const index = readJson(indexPath);
const metadata = readJson(metadataPath);
const indexed = (index.packages || []).find((item) => item.id === manifest.id);

if (!manifest.script || typeof manifest.script !== "string") {
  throw new Error("Package manifest has no script string.");
}

new vm.Script(manifest.script, { filename: manifestPath });
console.log("PASS: embedded Jinsb JavaScript parses.");

if (!indexed) throw new Error("Package ID is missing from repo.json.");
if (indexed.version !== manifest.version) {
  throw new Error(`Version mismatch: manifest=${manifest.version}, repo.json=${indexed.version}`);
}
if (indexed.script !== manifest.script) {
  throw new Error("Embedded script differs between package manifest and repo.json.");
}
if (metadata.id !== manifest.id || metadata.version !== manifest.version) {
  throw new Error("Source metadata ID/version does not match package manifest.");
}
console.log("PASS: package manifest, repo.json, and source metadata are consistent.");
