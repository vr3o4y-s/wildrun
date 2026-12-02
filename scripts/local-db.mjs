// Development/test D1 adapter: real SQLite transactions, never bundled for hosting.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
export function localDatabase(filename) {
  mkdirSync(path.dirname(filename), { recursive: true });
  const execute = (queries) => {
    const code = `import sqlite3,json,sys\np=json.load(sys.stdin)\nc=sqlite3.connect(p['file'])\nc.row_factory=sqlite3.Row\nout=[]\nwith c:\n for q in p['queries']:\n  cur=c.execute(q['sql'],q.get('args',[]))\n  out.append({'results':[dict(r) for r in cur.fetchall()] if cur.description else [],'meta':{'changes':cur.rowcount}})\nprint(json.dumps(out))`;
    const result = spawnSync('python', ['-c', code], {
      input: JSON.stringify({ file: filename, queries }),
      encoding: 'utf8',
      windowsHide: true,
    });
    if (result.status !== 0) throw new Error(result.stderr);
    return JSON.parse(result.stdout);
  };
  return {
    prepare(sql) {
      return {
        sql,
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async run() {
          return execute([this])[0];
        },
        async first() {
          return execute([this])[0].results[0] ?? null;
        },
      };
    },
    async batch(queries) {
      return execute(queries);
    },
  };
}
