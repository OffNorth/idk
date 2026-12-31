// Pour site.py : mêmes tirages de journées que scripts/year-mc.js (HALF=0 et 2, 1 000 parcours), jours fériés américains et séances de 2027 → exp/site.json, exp/tirages.bin
const fs = require('fs'), path = require('path');
const { rng, businessDays } = require('../../src/timeMachine'), { holiday } = require('../../src/blitz'), MC = require('../../src/mcDays.json');
const EXP = path.join(__dirname, 'exp'), iso = (t) => new Date(t * 1e3).toISOString().slice(0, 10), num = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5;
const dates = [];
for (let t = Date.parse(`${MC.from}T00:00:00Z`) / 1e3; dates.length < MC.days.length; t += 86400) if (![0, 6].includes(new Date(t * 1e3).getUTCDay())) dates.push(iso(t));
const t0 = Date.parse('2027-01-04T00:00:00Z') / 1e3, H = businessDays(t0, 365).length, out = [];
for (const L of [dates, dates.slice(Math.floor(dates.length / 2))]) {
  const rand = rng(20261209), off = dates.length - L.length;
  for (let k = 0; k < 1000 * H; k++) out.push(off + Math.floor(rand() * L.length));
}
const seances = [];
for (let t = t0; seances.length < 260; t += 86400) if (![0, 6].includes(new Date(t * 1e3).getUTCDay()) && !holiday(num(iso(t)))) seances.push(iso(t));
const jours = JSON.parse(fs.readFileSync(path.join(EXP, 'jours.json')));
fs.writeFileSync(path.join(EXP, 'tirages.bin'), Buffer.from(Int32Array.from(out).buffer));
fs.writeFileSync(path.join(EXP, 'site.json'), JSON.stringify({ dates, H, seances, feries: jours.filter((d) => holiday(num(d))) }));
console.log('jours', dates.length, dates[0], dates.at(-1), '| séances tirées par an', H, '| 252e séance de 2027 :', seances[251], '| fériés', jours.filter((d) => holiday(num(d))).length);
