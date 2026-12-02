# Hosting Wildline on Cloudflare (free)

The game, its files and the online leaderboard all run on Cloudflare's free plan:

- **Workers:** the leaderboard API, plus serving the game files.
- **D1:** the leaderboard database.

You get an HTTPS address like `https://<name>.<your-subdomain>.workers.dev`, where `<name>` is the `"name"` in `wrangler.jsonc`. HTTPS is required for camera controls.

## One-time setup

1. **Create a free Cloudflare account** at <https://dash.cloudflare.com/sign-up>.
2. **Use Node.js 22.12 or newer.** Check with `node -v`. If it is older, install the current LTS from <https://nodejs.org>.
3. In this folder, install and build:
   ```
   npm install
   npm run build
   ```
4. **Log in** (this opens your browser):
   ```
   npx wrangler@4 login
   ```
5. **Create the leaderboard database:**
   ```
   npx wrangler@4 d1 create wildline-leaderboard
   ```
   It prints a `database_id`. Put it in `wrangler.jsonc`, replacing the one that is there. Skip this step if you are redeploying to the account that already has the database. If Wrangler offers to add the database to the config for you, answer no: the game needs the binding to be called `DB`.
6. **Create the leaderboard tables** (applies everything in `drizzle/`):
   ```
   npx wrangler@4 d1 migrations apply DB --remote
   ```
7. **Deploy:**
   ```
   npm run deploy
   ```
   The last lines print your game's address. Open it to check:
   - The home screen loads, and the leaderboard says "All-time bests".
   - A finished run appears on the leaderboard.
   - Camera / Motion → **Start Camera** asks for camera permission.

## Updating the game later

```
npm run deploy
```

That rebuilds and uploads. If an update adds a new file in `drizzle/`, run step 6 again **before** deploying.

## How players are identified here

There is no sign-in on Cloudflare. Each browser gets an anonymous random player ID in a cookie (`wl_player`, valid for one year). Names typed on the home screen work as before. Clearing cookies or switching browsers starts a new player. Weight and height never leave the player's browser. Only each run's calorie estimate is sent with the score.

## Free plan limits

The free plan allows about 100,000 Worker requests per day. Game files served as static assets don't count toward that limit. D1 includes 5 GB of storage and millions of reads a day, so a hobby game stays well inside it. Check the current limits on Cloudflare's pricing page.

## Custom domain (optional)

In the Cloudflare dashboard, go to **Workers & Pages → your game → Settings → Domains & Routes → Add**. The domain must be on your Cloudflare account.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Leaderboard says "temporarily unavailable" | Run step 6 (migrations), and check that `database_id` in `wrangler.jsonc` matches your database. |
| Camera button does nothing or is blocked | Open the `https://` address, not `http://`. |
| `npm run deploy` fails to log in | Run `npx wrangler@4 login` again. |
| Wrangler complains about the Node version | Update Node.js (step 2). |
