#!/usr/bin/env node
/*
 * Prints the version of ProcessPond, such as 1.3.0, and checks that every file has the same one.
 * GitHub runs it before a release (.github/workflows/release.yml).
 *
 *   node tools/version.mjs          print and check
 *   node tools/version.mjs 1.4.0    write a new version into every file first
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(import.meta.dirname);
const FILES = [
  ['app/src/Program.cs', /(AssemblyVersion\(")([\d.]+)(\.0"\))/],
  ['app/src/app.manifest', /(<assemblyIdentity version=")([\d.]+)(\.0")/],
  ['helper/src/Program.cs', /(AssemblyVersion\(")([\d.]+)(\.0"\))/],
  ['macos/Resources/Info.plist', /(<key>CFBundleShortVersionString<\/key>\s*<string>)([\d.]+)(<\/string>)/],
];

const wanted = process.argv[2];
if (wanted && !/^\d+\.\d+\.\d+$/.test(wanted)) {
  console.error(`"${wanted}" is not a version such as 1.4.0`);
  process.exit(1);
}

const found = FILES.map(([name, pattern]) => {
  const file = path.join(root, name);
  let text = fs.readFileSync(file, 'utf8');
  if (!pattern.test(text)) throw new Error(`No version in ${name}`);
  if (wanted && text.match(pattern)[2] !== wanted) {
    text = text.replace(pattern, (all, before, version, after) => before + wanted + after);
    // macOS also counts the builds: a whole number that only grows.
    if (name.endsWith('.plist')) text = text.replace(/(<key>CFBundleVersion<\/key>\s*<string>)(\d+)/, (all, before, build) => before + (Number(build) + 1));
    fs.writeFileSync(file, text);
  }
  return [name, text.match(pattern)[2]];
});

if (new Set(found.map(([, version]) => version)).size > 1) {
  console.error('The versions differ:\n' + found.map(([name, version]) => `  ${version}  ${name}`).join('\n'));
  process.exit(1);
}
console.log(found[0][1]);
