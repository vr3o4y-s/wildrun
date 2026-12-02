const $ = (id) => document.getElementById(id);
const number = (n) => Math.floor(n).toLocaleString();
const kcalText = (k) => (k >= 100 ? Math.round(k).toLocaleString() : k.toFixed(1));
export class Leaderboard {
  constructor() {
    this.pending = null;
    this.generation = 0;
    try {
      this.hasName = !!localStorage.getItem('wildline-name');
      $('runner-name').value = localStorage.getItem('wildline-name') || 'Trail Runner';
    } catch {
      $('runner-name').value = 'Trail Runner';
    }
    $('runner-name').addEventListener('input', () => {
      this.hasName = true;
      try {
        localStorage.setItem('wildline-name', this.name());
      } catch {}
      clearTimeout(this.nameTimer);
      this.nameTimer = setTimeout(() => this.refresh(), 350);
    });
    $('leader-refresh').onclick = () => this.refresh();
    $('score-retry').onclick = () => this.submit();
    this.refresh();
    this.refreshTimer = setInterval(() => {
      if (!document.hidden && !$('menu').hidden) this.refresh();
    }, 15000);
    window.addEventListener('pagehide', () => {
      clearInterval(this.refreshTimer);
      clearTimeout(this.nameTimer);
    });
  }
  name() {
    return (
      $('runner-name')
        .value.trim()
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .slice(0, 18) || 'Trail Runner'
    );
  }
  async request(path, body) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(12000),
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const data = await response
      .json()
      .catch(() => ({ error: 'Online rankings are unavailable in this preview.' }));
    if (!response.ok) throw new Error(data.error || 'Could not reach the leaderboard.');
    return data;
  }
  async refresh() {
    const generation = ++this.generation;
    $('leader-refresh').disabled = true;
    $('leader-status').textContent = 'Connecting to the leaderboard…';
    try {
      const data = await this.request('/api/leaderboard?name=' + encodeURIComponent(this.name()));
      if (generation !== this.generation) return;
      if (!Array.isArray(data.entries))
        throw new Error('Online rankings are unavailable in this preview.');
      if (data.you && !this.hasName) {
        $('runner-name').value = data.you.name;
        this.hasName = true;
        try {
          localStorage.setItem('wildline-name', data.you.name);
        } catch {}
      }
      const list = $('leader-list');
      list.replaceChildren();
      for (const entry of data.entries) {
        const row = document.createElement('li');
        row.className = entry.isYou ? 'leader-row is-you' : 'leader-row';
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = String(entry.rank).padStart(2, '0');
        const player = document.createElement('span');
        player.className = 'leader-player';
        const name = document.createElement('strong');
        name.textContent = entry.name + (entry.isYou ? ' · YOU' : '');
        const detail = document.createElement('small');
        detail.className = 'leader-detail';
        if (entry.runner) {
          const tag = document.createElement('span');
          tag.className = `leader-runner is-${entry.runner}`;
          tag.textContent = entry.runner === 'girl' ? 'GIRL' : 'GUY';
          detail.append(tag);
        }
        if (entry.kcal > 0) {
          const kcal = document.createElement('span');
          kcal.className = 'leader-kcal';
          kcal.textContent = `${kcalText(entry.kcal)} kcal`;
          detail.append(kcal, ' · ');
        }
        detail.append(number(entry.distance) + ' m');
        player.append(name, detail);
        const score = document.createElement('strong');
        score.className = 'leader-score';
        score.textContent = number(entry.score);
        row.append(rank, player, score);
        list.append(row);
      }
      $('leader-empty').hidden = data.entries.length > 0;
      $('leader-status').textContent = 'All-time bests · updated just now';
      $('your-rank').textContent = data.you
        ? `${data.you.name}: #${data.you.rank} · ${number(data.you.score)} pts${data.you.kcal > 0 ? ` · ${kcalText(data.you.kcal)} kcal burned` : ''}`
        : 'New player · finish a run to join the leaderboard.';
    } catch (error) {
      if (generation === this.generation) $('leader-status').textContent = error.message;
    } finally {
      if (generation === this.generation) $('leader-refresh').disabled = false;
    }
  }
  start() {
    this.runName = this.name();
    this.run = this.request('/api/runs', {}).catch(() => null);
    $('score-status').textContent = '';
    $('score-retry').hidden = true;
  }
  // kcal: this run's calorie estimate (0 for keyboard runs or without body stats).
  finish(game, kcal = 0, runner) {
    const run = this.run,
      name = this.runName;
    if (!run || game.score < 1) return;
    this.run = null;
    const payload = {
      name,
      score: Math.floor(game.score),
      distance: Math.floor(game.distance),
      coins: game.coins,
      kcalTenths: Math.max(0, Math.round(kcal * 10)),
      ...(runner === 'guy' || runner === 'girl' ? { runner } : {}),
    };
    this.pending = { run, payload };
    this.submit();
  }
  async submit() {
    const pending = this.pending;
    if (!pending || this.saving) return;
    this.saving = true;
    $('score-status').textContent = 'Saving your score online…';
    $('score-retry').hidden = true;
    try {
      const session = await pending.run;
      if (!session)
        throw new Error(
          'This run started offline. Your local best is saved; reconnect before your next run.',
        );
      await this.request('/api/scores', { ...pending.payload, runId: session.runId });
      if (this.pending === pending) this.pending = null;
      $('score-status').textContent = 'Score saved. Your best run counts toward the leaderboard.';
      this.refresh();
    } catch (error) {
      $('score-status').textContent = error.message;
      $('score-retry').hidden = false;
    } finally {
      this.saving = false;
      if (this.pending && this.pending !== pending) this.submit();
    }
  }
}
