import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { localDatabase } from './scripts/local-db.mjs';
import { api } from './worker/index.js';
export default defineConfig({
  plugins: [
    {
      name: 'local-leaderboard',
      async configureServer(server) {
        const db = localDatabase('.local/leaderboard.sqlite');
        const schema = (
          await Promise.all(
            ['0000_leaderboard', '0001_named_players', '0002_calories', '0003_runner'].map((name) =>
              readFile('drizzle/' + name + '.sql', 'utf8'),
            ),
          )
        ).join('--> statement-breakpoint');
        for (const sql of schema.split('--> statement-breakpoint'))
          await db
            .prepare(
              sql
                .replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ')
                .replace('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS '),
            )
            .run()
            .catch((error) => {
              if (!/duplicate column/i.test(error.message)) throw error;
            });
        server.middlewares.use('/api', async (req, res) => {
          try {
            const origin = `http://${req.headers.host}`;
            const headers = new Headers(req.headers);
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const request = new Request(origin + '/api' + req.url, {
              method: req.method,
              headers,
              ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}),
            });
            const response = await api(request, { DB: db }, 'local-preview-player');
            res.writeHead(response.status, Object.fromEntries(response.headers));
            res.end(await response.text());
          } catch {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error:
                  'Local leaderboard unavailable. Python is required for the development database.',
              }),
            );
          }
        });
      },
    },
  ],
});
