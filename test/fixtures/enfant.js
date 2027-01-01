// Faux bot pour test/supervisor.test.js : une ligne par lancement dans TRACE, puis le rôle du moment (un par lancement, séparés par des virgules)
const fs = require('fs');
fs.appendFileSync(process.env.TRACE, `${process.env.BOT_CHILD} ${process.env.BOT_LAST_STOP || '-'}\n`);
const n = fs.readFileSync(process.env.TRACE, 'utf8').trim().split('\n').length, role = process.env.ROLES.split(',')[n - 1];
setInterval(() => process.send('ok'), 20);
if (role === 'tombe') setTimeout(() => process.exit(3), 60);
if (role === 'bloque') setTimeout(() => { for (;;); }, 60);
if (role === 'fini') setTimeout(() => process.exit(0), 60);
if (role === 'reglage') setTimeout(() => process.exit(78), 60);
if (role === 'tourne') process.on('SIGTERM', () => { fs.appendFileSync(process.env.TRACE, 'arrêt propre\n'); process.exit(0); });
