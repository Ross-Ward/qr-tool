import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const C = require('./core.js');
let fails = 0;
const ok = (n, c) => { if (!c) { fails++; console.error('  FAIL: ' + n); } };
const approx = (a, b) => Math.abs(a - b) < 1e-9;

const q=C.generate('hi',{ecLevel:'M'}); ok('size', q.size===q.version*4+17); ok('finder', q.modules[0][0]&&q.modules[6][6]);

if (fails) { console.error('image-tools/qr-tool: ' + fails + ' failed'); process.exit(1); }
else console.log('image-tools/qr-tool: ok');
