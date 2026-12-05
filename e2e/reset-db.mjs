import fs from 'node:fs';
fs.rmSync('./e2e/.data', { recursive: true, force: true });
