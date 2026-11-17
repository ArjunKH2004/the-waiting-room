# Hosting on Cloudflare

The Waiting Room runs entirely on Cloudflare, with no other server:

| Part | Cloudflare product |
| --- | --- |
| The game files (`client/dist`) | Workers Static Assets |
| API + multiplayer (presence, seats, chat, music) | a Worker + one **Durable Object** that holds every lounge |
| Messages, Helpful votes, visiting history, cached announcements | **D1** (SQLite) |

It all works on Cloudflare's **free plan** (Workers, SQLite-backed Durable Objects and D1 all have free tiers).

## One-time setup

You need a Cloudflare account (free) and **Node.js 22.13 or newer** (`node -v`).

1. **Install the project** (in the unzipped folder):

```bash
npm install
```

2. **Log in to Cloudflare.** A browser window opens; approve access.

```bash
npx wrangler login
```

3. **Create the database:**

```bash
npx wrangler d1 create waiting-room
```

   It prints a block containing `database_id = "…"`. Open `wrangler.toml` and replace
   `REPLACE_WITH_YOUR_DATABASE_ID` with that id.

4. **Deploy.** This builds the game, sets up the database tables and uploads everything:

```bash
npm run cf:deploy
```

   At the end it prints your address, for example `https://the-waiting-room.<your-subdomain>.workers.dev`.
   Open it on two devices: you'll see each other.

5. **Set the secrets.** Each command asks you to paste a value. Use long random strings and keep them somewhere
   safe.

```bash
npx wrangler secret put HASH_SECRET
```

```bash
npx wrangler secret put ADMIN_TOKEN
```

   - `HASH_SECRET` keeps visitor identities stable. If you skip it, the server generates one and stores it in D1.
   - `ADMIN_TOKEN` unlocks the moderation page at `/admin`.
   - Optional, for the ElevenLabs announcer voice:

```bash
npx wrangler secret put ELEVENLABS_API_KEY
```

   Each announcement is voiced the first time it plays and then served from D1.

## Already have the game on Cloudflare Pages?

A Pages site on its own only serves the game files, so the page shows "Only the game files are hosted here". You
can either:

- **Use the Worker's address instead** (simplest): after `npm run cf:deploy`, share
  `https://the-waiting-room.<you>.workers.dev`. It serves the game too. You can delete the Pages project.
- **Keep your Pages address** (e.g. `https://thewaitingroom.pages.dev`):
  1. Deploy the Worker as above (steps 1-5) and note its address.
  2. In `wrangler.toml`, make sure `ALLOWED_ORIGINS` contains your Pages address (it already lists
     `https://thewaitingroom.pages.dev`), and run `npm run cf:deploy` again if you changed it.
  3. In the Pages project, go to **Settings → Variables and Secrets** and add a **build** variable
     `VITE_SERVER_URL` = your Worker address (e.g. `https://the-waiting-room.<you>.workers.dev`), then
     **redeploy** the Pages project. If you upload builds yourself instead:

```bash
VITE_SERVER_URL=https://the-waiting-room.<you>.workers.dev npm run build
```

```bash
npx wrangler pages deploy client/dist --project-name thewaitingroom
```

   The page then talks to the Worker for multiplayer and messages. Pages doesn't stream video in byte ranges, which
   Safari prefers, so the Worker's own address is the better choice for Safari visitors.

## Your own domain (optional)

In the Cloudflare dashboard, open **Workers & Pages → the-waiting-room → Settings → Domains & Routes → Add →
Custom domain**, and enter, for example, `lounge.yourdomain.com`. The domain must be on Cloudflare. HTTPS and
WebSockets work automatically.

## Updating

After changing anything, run the same command again. Messages and history in D1 are kept.

```bash
npm run cf:deploy
```

## Trying the Cloudflare version on your computer

This runs the real Cloudflare runtime locally, with a local D1 database, at http://localhost:8787:

```bash
npm run cf:dev
```

(`npm run dev` still runs the plain Node.js version, which is quicker for editing.)

## Settings

Non-secret settings live in `wrangler.toml` under `[vars]`:

- `TIMEZONE`: the timezone for message dates.
- `PREMODERATE` (`"1"` = every message waits for review).
- `REPORT_THRESHOLD`, `DAY_LENGTH_MINUTES`.

Redeploy after changing them.

## Good to know

- **One Durable Object runs every lounge.** It goes to sleep when nobody is connected, so an empty lounge costs
  nothing. A single object comfortably handles the 24-visitor lounges; if you ever expect thousands of people at
  once, the lounges can be split into one object each.
- **Logs:** run `npx wrangler tail`, or open the Worker in the dashboard → **Logs**.
- **Database backup:** export it with:

```bash
npx wrangler d1 export waiting-room --remote --output backup.sql
```

## Alternatives

If you'd rather run the Node.js server yourself, it is still fully supported (`npm start`). Put it behind a
**Cloudflare Tunnel** (dashboard → Zero Trust → Networks → Tunnels) to serve it on your domain, or host the client
on Cloudflare Pages with `VITE_SERVER_URL` pointing at the server and `ALLOWED_ORIGINS` set on the server.
