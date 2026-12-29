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
| `MAP_LIMIT_MB` | `300` | Space all map pictures may use together |
| `TRUST_PROXY` | off, or on with Railway | Set to `1` behind a hosting proxy, so rate limits see real visitor addresses |

## Work on it

`npm run dev` starts the server and a live-reloading page. `npm test` and `npm run typecheck` check it.

`npm run test:browser` plays through the app in a real browser: joining, dice, damage, maps, netrunning, a phone and a server restart.
It uses a throwaway database. Before the first run, download its browser with `npx playwright install chromium`.
Add `-- --headed` to watch it.

GitHub runs all of these on every push to `main` and on pull requests. Results are under the repository's Actions tab, with
screenshots attached when a browser test fails.

- `shared/rules.ts`: every game rule, as plain functions
- `shared/data.ts`: stats, skills and the legal notice
- `server/game.ts`: who may do what, and what each person may see
- `client/src/`: the interface

The GM can remove players and close the room to new ones. Removing someone doesn't change the invite link,
so close the room too if they shouldn't come back.

There are no accounts. Each browser holds a private key for its seat in a room; "Copy my private link"
moves that seat to another device. Anyone with that link can act as you.

## Rules to check against your book

- Damage, wounds, death saves and initiative were compared with the community Foundry VTT system, not with the book. So were the range tables and injuries.
- Bringing someone back to 1 HP or more resets their death save penalty. Injuries keep adding theirs until fixed.
- New characters start with every stat at 5 and every skill at 0. Nothing checks point budgets.

## Combat

- **Range:** pick a range table for the weapon and enter the distance, and the app finds the DV. A typed DV wins over the distance.
  If the target dodges, type their Evasion total as the DV.
- **Autofire:** give the weapon its multiplier limit (usually 3 for SMGs, 4 for assault rifles). It uses 10 rounds and the Autofire
  skill, and a hit offers a "Roll damage" button with the multiplier worked out.
- **Critical injuries:** applying damage that causes one rolls it and adds it to the target. The app applies penalties to all actions,
  MOVE, ranged or melee attacks and death saves, and triple headshot damage. Penalties that depend on the situation (one hand, speech,
  sight, hearing, moving over 4 m) are reminders: use the Modifier box.

## Maps

Under GM tools, open Maps and upload a JPEG, PNG or WebP you have the right to use. Set how many squares fit across, then tick
"Show to players". New maps start fully hidden: drag with Reveal and Hide to change the fog. Players drag their own tokens, and tapping
one token and then another measures between them at 2 m a square.

Fog is applied on the server. Players are only sent the parts of the picture they may see, and hidden tokens aren't sent at all.
Pictures are stored in a `maps` folder next to the database.

## Netrunning

Give the character the Netrunner role and load programs on their sheet. The GM builds an architecture under GM tools, by hand or with
the random generator, then ticks "Open to players". The Netrunner jacks in from the NET page, which tracks NET Actions, rolls the
Interface abilities and programs, and reveals floors as they're found. The GM presses Attack for each Black ICE on its turn.

- Black ICE stats aren't included, because the homebrew policy doesn't allow them. Type them in once and the room remembers them by name.
- Players never receive DVs, Black ICE stats, unseen floors or contents they haven't earned.
- Effects other than damage are shown as reminders. The GM applies them.
- Not covered: branching architectures, two Netrunners in one architecture, Demons, loading your own Black ICE and enemy Netrunners' turns.

## GM generators

"Night Market and encounters" under GM tools rolls both. A market stays private until you tick "Show to players", and you can
rename, reprice or remove anything in it. It doesn't take payment, so players adjust their own eurobucks. Encounters are only shown
to the GM. They are short summaries that name the rulebook stat block to use, because the policy doesn't allow including the stats.

Not automated: other role abilities, suppressive fire, shotgun shells and explosions.

## Legal

Night Shift is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by RTG. This content references materials that are the property of R. Talsorian Games and its licensees.

Keep it free, summarize instead of copying book text, and don't add official art, logos or NPC stat blocks.
Policy: https://rtalsoriangames.com/homebrew-content-policy/
