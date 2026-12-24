/*
 * Texts in the person's own language. Every language is one file, lang/<code>.js, with English texts on
 * the left and translations on the right; the app and the helper read the same files. A text that is
 * missing there is shown in English. How to add a language: CONTRIBUTING.md.
 *
 * The page asks for lang/pt.js and then for lang/pt-br.js, which may change only some texts. Most of
 * the second kind do not exist; that is fine.
 */
(function (PP) {
  'use strict';

  const asked = new URLSearchParams(location.search).get('lang') || navigator.language || 'en';
  // Only letters, digits and hyphens: it becomes part of an address below.
  const code = /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(asked) ? asked.toLowerCase() : 'en';
  const texts = {};

  /** Called by the files in lang/. */
  PP.language = (more) => { Object.assign(texts, more); };

  /** The text in the chosen language. A value replaces the word in braces: t('{n} processes', 3). */
  PP.t = (english, value) => {
    let text = Object.prototype.hasOwnProperty.call(texts, english) ? texts[english] : english;
    if (typeof text === 'object') text = text[new Intl.PluralRules(code).select(value)] || text.other || english;
    return value === undefined ? text : text.replace(/\{\w+\}/, () => value);
  };

  document.documentElement.lang = code;
  PP.rightToLeft = /^(ar|fa|he|ur)\b/.test(code);

  const parts = code.split('-');
  if (parts[0] === 'en') return;
  const folder = new URL('../lang/', document.currentScript.src).href;
  // document.write keeps the order: the texts are there before the next script on the page starts.
  parts.forEach((p, i) => document.write('<script src="' + folder + parts.slice(0, i + 1).join('-') + '.js"><\/script>'));
})(window.ProcessPond = window.ProcessPond || {});
