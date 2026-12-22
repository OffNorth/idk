const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// Telegram (parse_mode HTML) refuse toute balise inconnue (« Unsupported start tag "name" ») : un « <mot> » écrit en clair
// dans un message doit être échappé (&lt;mot&gt;). Les commentaires et la balise <think> (filtrée par regex) ne comptent pas.
const OK = new Set(['b', 'i', 'u', 's', 'code', 'pre', 'strong', 'em', 'blockquote', 'tg-spoiler', 'think']);
test('messages Telegram : aucune balise HTML inconnue écrite en clair dans le code', () => {
  const files = ['bot.js', ...fs.readdirSync(path.join(__dirname, '../src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
  const bad = [];
  for (const f of files) {
    fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const m of line.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)>/g)) if (!OK.has(m[1])) bad.push(`${f}:${i + 1} <${m[1]}>`);
    });
  }
  assert.deepStrictEqual(bad, []);
});
