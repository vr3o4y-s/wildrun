import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import worker, { api as serverApi, validateResult, validKcal } from '../worker/index.js';
import { localDatabase } from '../scripts/local-db.mjs';
globalThis.crypto ??= webcrypto;
const origin = 'https://game.example';
// Test-only header: the real server never reads the player from a header.
const api = (req, env, now) => serverApi(req, env, req.headers.get('x-test-user'), now);
function request(route, user, body) {
  return new Request(origin + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(user ? { 'x-test-user': user } : {}),
      Origin: origin,
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wildline-leader-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const DB = localDatabase(path.join(dir, 'test.sqlite'));
  for (const sql of (
    await Promise.all(
      ['0000_leaderboard', '0001_named_players', '0002_calories', '0003_runner'].map((name) =>
        readFile(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8'),
      ),
    )
  )
    .join('--> statement-breakpoint')
    .split('--> statement-breakpoint'))
    await DB.prepare(sql).run();
  return { DB };
}
async function submit(env, user, score, name = 'Runner', now = 100000) {
  const run = await (await api(request('/api/runs', user, {}), env, now)).json();
  return api(
    request('/api/scores', user, { runId: run.runId, score, distance: score, coins: 0, name }),
    env,
    now + 60000,
  );
}
test('online leaderboard ranks users, preserves best, and shares across sessions without exposing identity', async (t) => {
  const env = await setup(t);
  await submit(env, 'alice', 200, 'Fern');
  await submit(env, 'bob', 400, 'Moss');
  await submit(env, 'alice', 100, 'Fern');
  const data = await (await api(request('/api/leaderboard', 'alice'), env)).json();
  assert.deepEqual(
    data.entries.map((r) => r.score),
    [400, 200],
  );
  assert.equal(data.you.rank, 2);
  assert.equal(data.entries[1].isYou, true);
  assert(!JSON.stringify(data).includes('alice'));
  assert(!JSON.stringify(data).includes('user_id'));
});
test('one run cannot be replayed or submitted by another player', async (t) => {
  const env = await setup(t),
    run = await (await api(request('/api/runs', 'a', {}), env, 1000)).json();
  const body = { runId: run.runId, name: 'Oak', score: 80, distance: 80, coins: 0 };
  assert.equal((await api(request('/api/scores', 'b', body), env, 11000)).status, 409);
  assert.equal((await api(request('/api/scores', 'a', body), env, 11000)).status, 200);
  await api(request('/api/scores', 'a', { ...body, score: 160 }), env, 11000);
  const data = await (await api(request('/api/leaderboard', 'a'), env)).json();
  assert.equal(data.you.score, 80);
});
test('rejects unauthenticated, cross-origin, malformed, and implausible scores', async (t) => {
  const env = await setup(t);
  assert.equal((await api(request('/api/leaderboard', null), env)).status, 401);
  const bad = request('/api/runs', 'a', {});
  bad.headers.set('Origin', 'https://other.example');
  assert.equal((await api(bad, env)).status, 403);
  assert(!validateResult({ name: 'X', score: Infinity, distance: 20, coins: 0 }, 1000));
  assert(!validateResult({ name: 'X', score: 10000, distance: 10000, coins: 0 }, 1000));
  assert(!validateResult({ name: 'X', score: 20, distance: 1, coins: 0 }, 1000));
  assert(!validateResult({ name: '\n', score: 20, distance: 20, coins: 0 }, 1000));
});
test('ties have stable ranks and only ten players appear while own rank remains available', async (t) => {
  const env = await setup(t);
  for (let i = 0; i < 12; i++)
    await env.DB.prepare('INSERT INTO leaderboard VALUES(?,?,?,?,?,?)')
      .bind('user' + i, 'Runner ' + i, 120 - i, 100, 0, 1000)
      .run();
  const data = await (await api(request('/api/leaderboard', 'user11'), env)).json();
  assert.equal(data.entries.length, 10);
  assert.equal(data.you.rank, 12);
});

test('different names on one account get separate entries and case-only edits keep a best', async (t) => {
  const env = await setup(t);
  await submit(env, 'shared', 300, 'Alice');
  await submit(env, 'shared', 120, 'Bob');
  await submit(env, 'shared', 100, 'ALICE');
  const data = await (await api(request('/api/leaderboard?name=Bob', 'shared'), env)).json();
  assert.equal(data.entries.length, 2);
  assert.deepEqual(
    data.entries.map((r) => r.score),
    [300, 120],
  );
  assert.equal(data.you.name, 'Bob');
  assert.equal(data.you.rank, 2);
  assert.equal(data.entries[0].isYou, false);
  const fresh = await (await api(request('/api/leaderboard?name=Charlie', 'shared'), env)).json();
  assert.equal(fresh.you, null);
});
test('existing scores survive migration and playing a lower score under the same name', async (t) => {
  const env = await setup(t);
  await env.DB.prepare('INSERT INTO leaderboard VALUES(?,?,?,?,?,?)')
    .bind('shared', 'Original', 800, 800, 0, 1)
    .run();
  await submit(env, 'shared', 100, 'New Player');
  await submit(env, 'shared', 50, 'Original');
  const data = await (await api(request('/api/leaderboard?name=Original', 'shared'), env)).json();
  assert.equal(data.entries.length, 2);
  assert.equal(data.you.score, 800);
});
test("calories add up across a player's runs while best score stays from the best run", async (t) => {
  const env = await setup(t);
  const run = async (user, score, kcalTenths, name) => {
    const r = await (await api(request('/api/runs', user, {}), env, 100000)).json();
    return api(
      request('/api/scores', user, {
        runId: r.runId,
        score,
        distance: score,
        coins: 0,
        name,
        kcalTenths,
      }),
      env,
      100000 + 5 * 60000,
    );
  };
  assert.equal((await run('a', 300, 123, 'Fern')).status, 200);
  assert.equal((await run('a', 100, 250, 'Fern')).status, 200); // lower score, but calories still count
  await run('a', 50, 0, 'Fern'); // keyboard run: no calories
  await run('b', 200, undefined, 'Moss'); // older client without the field
  const data = await (await api(request('/api/leaderboard?name=Fern', 'a'), env)).json();
  const fern = data.entries.find((e) => e.name === 'Fern'),
    moss = data.entries.find((e) => e.name === 'Moss');
  assert.equal(fern.score, 300);
  assert.equal(fern.kcal, 37.3);
  assert.equal(data.you.kcal, 37.3);
  assert.equal(moss.kcal, 0);
});
test('implausible calorie totals are rejected and legacy players show none', async (t) => {
  const env = await setup(t);
  assert(validKcal(0, 0) && validKcal(undefined, 0) && validKcal(1500, 5 * 60000));
  assert(
    !validKcal(-1, 60000) && !validKcal(1.5, 60000) && !validKcal(5000, 60000),
    'over 30 kcal/min, negative or fractional',
  );
  const r = await (await api(request('/api/runs', 'x', {}), env, 0)).json();
  assert.equal(
    (
      await api(
        request('/api/scores', 'x', {
          runId: r.runId,
          score: 100,
          distance: 100,
          coins: 0,
          name: 'Ash',
          kcalTenths: 99999,
        }),
        env,
        60000,
      )
    ).status,
    400,
  );
  await env.DB.prepare('INSERT INTO leaderboard VALUES(?,?,?,?,?,?)')
    .bind('old', 'Elder', 500, 500, 0, 1)
    .run();
  const data = await (await api(request('/api/leaderboard', 'old'), env)).json();
  assert.equal(data.you.kcal, 0);
});
test("the leaderboard shows each player's runner, latest choice wins, unknown values are rejected", async (t) => {
  const env = await setup(t);
  const run = async (user, score, body, name) => {
    const r = await (await api(request('/api/runs', user, {}), env, 100000)).json();
    return api(
      request('/api/scores', user, {
        runId: r.runId,
        score,
        distance: score,
        coins: 0,
        name,
        ...body,
      }),
      env,
      100000 + 60000,
    );
  };
  await run('a', 300, { runner: 'guy' }, 'Fern');
  await run('a', 100, { runner: 'girl' }, 'Fern');
  await run('b', 200, {}, 'Moss');
  assert.equal((await run('c', 50, { runner: 'robot' }, 'Bolt')).status, 400);
  const data = await (await api(request('/api/leaderboard?name=Fern', 'a'), env)).json();
  assert.equal(data.entries.find((e) => e.name === 'Fern').runner, 'girl');
  assert.equal(data.entries.find((e) => e.name === 'Moss').runner, null);
});
test('cookie identity: anonymous player per browser, forged sign-in header ignored', async (t) => {
  const env = await setup(t);
  const call = (route, { cookie, forged, body } = {}) =>
    worker.fetch(
      new Request(origin + route, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(forged ? { 'oai-authenticated-user-id': forged } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
  const first = await call('/api/leaderboard');
  assert.equal(first.status, 200);
  const set = first.headers.get('Set-Cookie');
  assert.match(
    set,
    /^wl_player=[0-9a-f-]{36}; Path=\/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax$/,
  );
  const cookie = set.split(';')[0];
  const run = await (await call('/api/runs', { cookie, body: {} })).json();
  await env.DB.prepare('UPDATE run_sessions SET started_at=started_at-120000').run();
  assert.equal(
    (
      await call('/api/scores', {
        cookie,
        body: { runId: run.runId, name: 'Fern', score: 100, distance: 100, coins: 0 },
      })
    ).status,
    200,
  );
  const mine = await (await call('/api/leaderboard?name=Fern', { cookie })).json();
  assert.equal(mine.you.name, 'Fern');
  assert.equal(
    (await call('/api/leaderboard', { cookie })).headers.get('Set-Cookie'),
    null,
    'existing cookie is reused',
  );
  assert.match(
    (await env.DB.prepare('SELECT user_id FROM leaderboard_players').first()).user_id,
    /^anon:[0-9a-f-]{36}$/,
    'stored ID format must not change',
  );
  // A forged identity header cannot act as another player.
  const forged = await (
    await call('/api/leaderboard?name=Fern', { forged: 'anon:' + cookie.split('=')[1] })
  ).json();
  assert.equal(forged.you, null);
});
