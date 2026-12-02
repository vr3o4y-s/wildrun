import { mkdir, readFile, writeFile, readdir, rename } from 'node:fs/promises';
const entries = await readdir('dist');
await mkdir('dist/client', { recursive: true });
for (const entry of entries) await rename(`dist/${entry}`, `dist/client/${entry}`);
await mkdir('dist/server', { recursive: true });
const html = await readFile('dist/client/index.html', 'utf8');
// Serve the entry document directly; deployment serves dist/client assets.
const worker = await readFile('worker/index.js', 'utf8');
await writeFile('dist/server/index.js', `const GAME_HTML=${JSON.stringify(html)};\n` + worker);
