// Fails if apps-script/Core.gs drifted from core.js
const fs = require('fs'), path = require('path');
const a = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');
const b = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Core.gs'), 'utf8');
if (a !== b) { console.error('apps-script/Core.gs differs from core.js — run: npm run sync'); process.exit(1); }
console.log('Core.gs in sync');
