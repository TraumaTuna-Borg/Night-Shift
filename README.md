# Night Shift

A shared online table for use with Cyberpunk RED: rooms, character sheets, dice, initiative and damage.
You need the rulebook to play.

## Run it

Install Node.js 22.13 or newer from https://nodejs.org, then in this folder:

    npm install
    npm run build
    npm start

Open http://localhost:3000. Rooms are saved in `data/rooms.db`; back that file up to keep your campaign.

## Put it online with Railway

1. At https://railway.com, create a project from this GitHub repository. No build settings are needed.
2. Attach a volume to the service with the mount path `/data`, then deploy. Campaigns are saved there.
3. In the service's Settings, under Networking, choose Generate Domain. That address is your permanent link.

Until a volume is attached, the app refuses to create rooms, because Railway would erase them on the next
deploy. `/api/health` shows `"storage":"ready"` once it is set up. Each push to `main` redeploys the app and
disconnects players for a moment.

Any other host works too if it supports WebSockets and HTTPS and keeps files between restarts.

## Settings

| Variable | Default | Use |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `DATABASE_FILE` | `data/rooms.db`, or the Railway volume | Where rooms are saved |
| `TRUST_PROXY` | off, or on with Railway | Set to `1` behind a hosting proxy, so rate limits see real visitor addresses |

## Work on it

`npm run dev` starts the server and a live-reloading page. `npm test` and `npm run typecheck` check it.

- `shared/rules.ts`: every game rule, as plain functions
- `shared/data.ts`: stats, skills and the legal notice
- `server/game.ts`: who may do what, and what each person may see
- `client/src/`: the interface

The GM can remove players and close the room to new ones. Removing someone doesn't change the invite link,
so close the room too if they shouldn't come back.

There are no accounts. Each browser holds a private key for its seat in a room; "Copy my private link"
moves that seat to another device. Anyone with that link can act as you.

## Rules to check against your book

- Damage, wounds, death saves and initiative were compared with the community Foundry VTT system, not with the book.
- After stabilizing someone, reset their death save penalty yourself.
- New characters start with every stat at 5 and every skill at 0. Nothing checks point budgets.

Not automated: autofire damage, range tables, the critical injury table, role abilities, netrunning.

## Legal

Night Shift is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by RTG. This content references materials that are the property of R. Talsorian Games and its licensees.

Keep it free, summarize instead of copying book text, and don't add official art, logos or NPC stat blocks.
Policy: https://rtalsoriangames.com/homebrew-content-policy/
