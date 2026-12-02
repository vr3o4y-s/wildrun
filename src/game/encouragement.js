// Use simulation time, so pauses cannot accumulate or release queued praise.
export class Encouragement {
  constructor() {
    this.reset();
  }
  reset() {
    this.last = -Infinity;
    this.distance = 0;
    this.coins = 0;
    this.moves = 0;
    this.record = false;
  }
  event(type, game) {
    if (game.state !== 'running' || !['jump', 'slide'].includes(type)) return null;
    this.moves++;
    if (this.moves % 3 !== 0 || game.aliveTime - this.last < 8) return null;
    this.last = game.aliveTime;
    return type === 'jump' ? 'NICE JUMP! KEEP IT UP.' : 'SMOOTH SLIDE. YOU’VE GOT THIS!';
  }
  update(game, best) {
    if (game.state !== 'running') return null;
    const distance = Math.floor(game.distance / 250),
      coins = Math.floor(game.coins / 25);
    const record = best > 0 && game.score > best && !this.record;
    const reachedDistance = distance > this.distance,
      reachedCoins = coins > this.coins;
    this.distance = distance;
    this.coins = coins;
    if (record) this.record = true;
    if (game.aliveTime - this.last < 8) return null;
    const message = record
      ? 'NEW PERSONAL BEST. KEEP GOING!'
      : reachedDistance
        ? `${distance * 250} m · LOOK HOW FAR YOU’VE COME!`
        : reachedCoins
          ? `${coins * 25} COINS · YOU’RE ON A ROLL!`
          : null;
    if (message) this.last = game.aliveTime;
    return message;
  }
}
