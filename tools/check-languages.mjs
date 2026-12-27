#!/usr/bin/env node
/*
 * Checks the languages in wallpaper/lang. GitHub runs it for every pull request.
 *
 * Usage:  node tools/check-languages.mjs [code]
 *
 * Mistakes (exit code 1): a file that cannot be read, a text the program does not have, a changed {word},
 * and an en.js that does not match the program. A missing translation is only reported, because the
 * program shows that text in English.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANG = path.join(ROOT, 'wallpaper', 'lang');
const only = process.argv[2] && process.argv[2].toLowerCase();
let mistakes = 0, missing = 0;
const mistake = (file, text) => { mistakes++; console.log(`✗ ${file}: ${text}`); };
const short = (text) => JSON.stringify(text.length > 70 ? text.slice(0, 70) + '…' : text);
const words = (text) => (text.match(/\{\w+\}/g) || []).sort().join(' ');

// ---------------------------------------------------------------- the texts the program uses
function usedTexts() {
  const used = new Set();
  const walk = (folder, ending) => fs.readdirSync(path.join(ROOT, folder), { recursive: true })
    .filter((f) => f.endsWith(ending)).map((f) => fs.readFileSync(path.join(ROOT, folder, f), 'utf8'));
  for (const code of [...walk('app/src', '.cs'), ...walk('helper/src', '.cs'), ...walk('macos/Sources', '.swift')])
    for (const [, text] of code.replace(/^\s*\/\/.*$/gm, '').matchAll(/\bT\(("(?:[^"\\]|\\.)*")/g)) used.add(JSON.parse(text));
  for (const code of [...walk('wallpaper/js', '.js'), ...walk('app/page', '.js')])
    for (const [, text] of code.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) used.add(text.replace(/\\(.)/g, '$1'));

  for (const [, text] of fs.readFileSync(path.join(ROOT, 'wallpaper/js/core/festive.js'), 'utf8').matchAll(/'((?:Merry|Happy) [^']*!)'/g)) used.add(text);

  // Names of the fish.
  const manifest = fs.readFileSync(path.join(ROOT, 'wallpaper/assets/kenney/manifest.js'), 'utf8');
  for (const [, name] of manifest.matchAll(/"en": "([^"]+)"/g)) used.add(name);

  // The options, taken apart the same way as in app/page/settings.js.
  const page = fs.readFileSync(path.join(ROOT, 'app/page/settings.js'), 'utf8');
  const list = (name) => [...new RegExp(`const ${name} = \\[(.*?)\\]`).exec(page)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const skip = list('SKIP'), noHint = list('NO_HINT');
  const options = JSON.parse(fs.readFileSync(path.join(ROOT, 'wallpaper/LivelyProperties.json'), 'utf8'));
  for (const [name, option] of Object.entries(options)) {
    if (skip.includes(name) || /Color2$/.test(name)) continue;
    if (options[name + '2']) { used.add(option.text.split(':')[0]); continue; }
    const [, label, hint] = /^(.*?)(?: \((.*)\))?$/.exec(option.text);
    used.add(label);
    if (hint && !noHint.includes(name)) used.add(hint[0].toUpperCase() + hint.slice(1));
    for (const item of option.items || []) if (!/^\d+(%| [MG]B)$/.test(item)) used.add(item);
  }
  return used;
}

// ---------------------------------------------------------------- one file
function read(file) {
  const text = fs.readFileSync(path.join(LANG, file), 'utf8').replace(/^\s*\/\/.*$/gm, '').trim();
  const body = /^ProcessPond\.language\((\{[\s\S]*\})\);$/.exec(text);
  if (!body) { mistake(file, 'it must look like en.js: ProcessPond.language({ … });'); return null; }
  try { return JSON.parse(body[1]); }
  catch (e) { mistake(file, `${e.message}. Look for a missing or extra comma or quotation mark; a quotation mark inside a text is written \\"`); return null; }
}

const used = usedTexts();
const english = read('en.js') || {};
for (const text of used) if (!(text in english)) mistake('en.js', `add ${short(text)}`);
for (const text of Object.keys(english)) {
  if (!used.has(text)) mistake('en.js', `the program does not use ${short(text)}`);
  if (typeof english[text] === 'string' && english[text] !== text) mistake('en.js', `both sides must be the same: ${short(text)}`);
}

const files = fs.readdirSync(LANG).filter((f) => f !== 'en.js' && (!only || f === only + '.js'));
if (only && only !== 'en' && !files.length) mistake(only + '.js', 'there is no such file in wallpaper/lang');
for (const file of files) {
  const code = file.replace(/\.js$/, '');
  if (!/^[a-z]{2,3}(-[a-z0-9]+)*\.js$/.test(file)) { mistake(file, 'the name must be a language code in small letters, like nb.js or pt-pt.js'); continue; }
  if (!/^\/\/ \S.* \(.+\)/.test(fs.readFileSync(path.join(LANG, file), 'utf8'))) mistake(file, 'the first line must be the name of the language, like: // Deutsch (German)');
  const texts = read(file);
  if (!texts) continue;
  for (const [key, value] of Object.entries(texts)) {
    if (!(key in english)) { mistake(file, `the program has no text ${short(key)}. The left side stays in English`); continue; }
    const plural = typeof english[key] === 'object';
    if (plural !== (typeof value === 'object' && value !== null)) { mistake(file, `${short(key)} must be written the same way as in en.js`); continue; }
    if (plural) {
      const forms = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
      for (const form of forms) if (!value[form]) mistake(file, `${short(key)} needs the form "${form}"`);
      for (const form of Object.keys(value)) if (!forms.includes(form)) mistake(file, `${short(key)}: this language has no form "${form}", only ${forms.join(', ')}`);
    }
    for (const text of plural ? Object.values(value) : [value]) {
      if (typeof text !== 'string' || !text.trim()) mistake(file, `${short(key)} is empty`);
      else if (words(text) !== words(key)) mistake(file, `${short(key)} must keep ${words(key) || 'no words in braces'}`);
      // Windows does not accept a longer text for an icon by the clock.
      else if (key === 'ProcessPond – wallpaper helper' && text.length > 63) mistake(file, `${short(key)} may have at most 63 characters, not ${text.length}`);
    }
  }
  const absent = Object.keys(english).filter((key) => !(key in texts));
  missing += absent.length;
  console.log(`  ${file}: ${Object.keys(english).length - absent.length} of ${Object.keys(english).length} texts`);
  for (const key of absent) console.log(`    not translated yet: ${short(key)}`);
}
console.log(mistakes ? `\n${mistakes} mistake(s).` : `\nNo mistakes${missing ? `, ${missing} text(s) will be shown in English` : ''}.`);
process.exitCode = mistakes ? 1 : 0;
