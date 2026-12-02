const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export function validateResult(body, elapsed) {
  const { score, distance, coins, name } = body;
  return (
    typeof name === 'string' &&
    name.trim().length >= 1 &&
    name.trim().length <= 18 &&
    !/[\u0000-\u001f\u007f]/.test(name) &&
    [score, distance, coins].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    score > 0 &&
    elapsed >= 0 &&
    elapsed <= 86400000 &&
    distance <= (elapsed / 1000) * 40 + 40 &&
    coins <= distance * 4 + 20 &&
    score <= distance * 2 + coins * 5 + 10 &&
    validKcal(body.kcalTenths, elapsed) &&
    (body.runner === undefined || body.runner === 'guy' || body.runner === 'girl')
  );
}
// Calories (in tenths of a kcal) are optional: 0 for keyboard runs or without body stats.
// Anything above 30 kcal/min (well past an all-out sprint) for the run's length is rejected.
export function validKcal(kcalTenths = 0, elapsed = 0) {
  return (
    Number.isSafeInteger(kcalTenths) &&
    kcalTenths >= 0 &&
    kcalTenths <= Math.ceil((elapsed / 60000) * 30 * 10) + 10
  );
}
// user: the player ID chosen by the server (never taken from a request header).
export async function api(request, env, user, now = Date.now()) {
  const url = new URL(request.url);
  if (!user) return json({ error: 'Player could not be identified.' }, 401);
  if (!env.DB) return json({ error: 'Leaderboard is temporarily unavailable.' }, 503);
  if (request.method === 'GET' && url.pathname === '/api/leaderboard') {
    const selectedName = url.searchParams.get('name');
    // Preserve existing account scores without mutating the applied migration.
    const players = `SELECT user_id,name_key,name,score,distance,coins,achieved_at,kcal_tenths,runner FROM leaderboard_players
      UNION ALL SELECT user_id,lower(trim(name)),name,score,distance,coins,achieved_at,0,NULL FROM leaderboard old
      WHERE NOT EXISTS(SELECT 1 FROM leaderboard_players p WHERE p.user_id=old.user_id AND p.name_key=lower(trim(old.name)))`;
    const ranked = `SELECT *,ROW_NUMBER() OVER (ORDER BY score DESC, achieved_at ASC, user_id ASC,name_key ASC) AS rank FROM (${players})`;
    const mineQuery =
      selectedName === null
        ? env.DB.prepare(`SELECT * FROM (${ranked}) WHERE user_id=? ORDER BY rank LIMIT 1`).bind(
            user,
          )
        : env.DB.prepare(
            `SELECT * FROM (${ranked}) WHERE user_id=? AND name_key=lower(trim(?))`,
          ).bind(user, selectedName);
    const [top, mine] = await env.DB.batch([
      env.DB.prepare(`SELECT * FROM (${ranked}) ORDER BY rank LIMIT 10`),
      mineQuery,
    ]);
    const clean = (row) =>
      row
        ? {
            name: row.name,
            score: row.score,
            distance: row.distance,
            kcal: (row.kcal_tenths || 0) / 10,
            runner: row.runner || null,
            rank: row.rank,
            isYou: row.user_id === user && row.name_key === mine.results[0]?.name_key,
          }
        : null;
    return json({ entries: top.results.map(clean), you: clean(mine.results[0]) });
  }
  if (request.method !== 'POST') return json({ error: 'Not found.' }, 404);
  if (request.headers.get('Origin') !== url.origin)
    return json({ error: 'Invalid request origin.' }, 403);
  if (!request.headers.get('content-type')?.includes('application/json'))
    return json({ error: 'JSON required.' }, 415);
  if (Number(request.headers.get('content-length')) > 2048)
    return json({ error: 'Request too large.' }, 413);
  const text = await request.text();
  if (text.length > 2048) return json({ error: 'Request too large.' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'Invalid request.' }, 400);
  if (url.pathname === '/api/runs') {
    const id = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO run_sessions(user_id,run_id,started_at,consumed) VALUES(?,?,?,0) ON CONFLICT(user_id) DO UPDATE SET run_id=excluded.run_id,started_at=excluded.started_at,consumed=0',
    )
      .bind(user, id, now)
      .run();
    return json({ runId: id });
  }
  if (url.pathname === '/api/scores') {
    if (typeof body.runId !== 'string' || body.runId.length > 64)
      return json({ error: 'Invalid run.' }, 400);
    const session = await env.DB.prepare(
      'SELECT started_at,consumed FROM run_sessions WHERE user_id=? AND run_id=?',
    )
      .bind(user, body.runId)
      .first();
    if (!session) return json({ error: 'This run expired. Start a new run to compete.' }, 409);
    if (!validateResult(body, now - session.started_at))
      return json({ error: 'This score could not be verified.' }, 400);
    if (session.consumed) return json({ saved: true });
    const name = body.name.trim();
    const legacy = await env.DB.prepare(
      'SELECT score,distance,coins,achieved_at FROM leaderboard WHERE user_id=? AND lower(trim(name))=lower(?)',
    )
      .bind(user, name)
      .first();
    const best = legacy && legacy.score >= body.score ? legacy : { ...body, achieved_at: now };
    // A name identifies a player within this account. Case-only edits reuse the same entry.
    await env.DB.batch([
      // Best score/distance/coins are kept from the best run; calories add up over every run;
      // the runner (guy/girl) is the one used most recently.
      env.DB.prepare(
        `INSERT INTO leaderboard_players(user_id,name_key,name,score,distance,coins,achieved_at,kcal_tenths,runner)
        SELECT user_id,lower(?),?,?,?,?,?,?,? FROM run_sessions WHERE user_id=? AND run_id=? AND consumed=0
        ON CONFLICT(user_id,name_key) DO UPDATE SET name=excluded.name,kcal_tenths=leaderboard_players.kcal_tenths+excluded.kcal_tenths,runner=COALESCE(excluded.runner,leaderboard_players.runner),
        distance=CASE WHEN excluded.score>leaderboard_players.score THEN excluded.distance ELSE leaderboard_players.distance END,
        coins=CASE WHEN excluded.score>leaderboard_players.score THEN excluded.coins ELSE leaderboard_players.coins END,
        achieved_at=CASE WHEN excluded.score>leaderboard_players.score THEN excluded.achieved_at ELSE leaderboard_players.achieved_at END,
        score=MAX(leaderboard_players.score,excluded.score)`,
      ).bind(
        name,
        name,
        best.score,
        best.distance,
        best.coins,
        best.achieved_at,
        body.kcalTenths || 0,
        body.runner ?? null,
        user,
        body.runId,
      ),
      env.DB.prepare('UPDATE run_sessions SET consumed=1 WHERE user_id=? AND run_id=?').bind(
        user,
        body.runId,
      ),
    ]);
    return json({ saved: true });
  }
  return json({ error: 'Not found.' }, 404);
}
// There is no sign-in: each browser gets an anonymous random ID in a cookie.
// Keep the "anon:" prefix; existing leaderboard rows are stored under it.
export function playerIdentity(request) {
  const found = (request.headers.get('Cookie') || '').match(
    /(?:^|;\s*)wl_player=([0-9a-f-]{36})(?:;|$)/,
  );
  const id = found ? found[1] : crypto.randomUUID();
  return {
    user: 'anon:' + id,
    setCookie: found
      ? null
      : `wl_player=${id}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`,
  };
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path.startsWith('/api/')) {
        const identity = playerIdentity(request),
          response = await api(request, env, identity.user);
        if (!identity.setCookie) return response;
        const withCookie = new Response(response.body, response);
        withCookie.headers.append('Set-Cookie', identity.setCookie);
        return withCookie;
      }
      if (path === '/' || path === '/index.html')
        return new Response(GAME_HTML, {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
        });
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    } catch (error) {
      console.error('Leaderboard request failed', error.message);
      return json({ error: 'Leaderboard is temporarily unavailable. Please retry.' }, 503);
    }
  },
};
