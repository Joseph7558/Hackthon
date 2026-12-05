# SkillLoop 3.0

SkillLoop is a peer-learning application. Members can request one-to-one teaching or queue for a 4-, 6-, or 8-person loop. Each community member teaches once and learns once across two scheduled rounds. The app uses Node.js, vanilla HTML/CSS/JavaScript, and a single persistent JSON file.

## Run on a fresh Windows PC

1. Install Node.js 20 or newer and VS Code. Check the installation with `node --version`.
2. Extract the archive, open the `skillloop` folder in VS Code, and open a PowerShell terminal there.
3. Run `npm.cmd test`. The project has no npm packages to install.
4. Run `npm.cmd start` and open [localhost:3000](http://localhost:3000). Alternatively, run `node server.js`. Stop with Ctrl+C.
5. Register an account, then add skills, preferences, and future availability in Profile.

## Demo mode

Stop the server and run the following in PowerShell.

```powershell
$env:DEMO_MODE = '1'
npm.cmd start
```

Demo mode defaults to `demo-v2-data/db.json`. The seed creates 15 users and uses all six catalog sections. It leaves the previous `demo-data` directory and regular `data/db.json` untouched. All seeded accounts use **Demo12345**.

Sign in as `joseph@demo.local`. Home shows a pending Cybersecurity request from Priya. Open **Review requests** to accept or decline it in My Loops. The request and unread notification are stored in the database. Restarting the server preserves the decision.

For a four-member demo, use `group-4-1@demo.local` through `group-4-4@demo.local`. For six, use `group-6-1@demo.local` through `group-6-6@demo.local`. For eight, use the four group-4 accounts plus `group-8-5@demo.local` through `group-8-8@demo.local`. Use separate browser profiles and select the same cohort size on every account.


## Profile and matching

The built-in Skill Catalog is a small original seed with stable IDs, aliases, and specializations. It is available in Profile. The picker appends an editable row. Custom skills can be entered directly.

- Teaching uses `Python|4|Automation|https://example.com/evidence`.
- Learning uses `Python|1|3|Automation`, where 1 is current level and 3 is target. Levels run from 1 (beginner) to 4 (expert). Specialization and evidence are optional.
- Enter availability as `2099-01-01|17:00|20:00`. Enter separate teaching and learning windows. Enter dates and times in the same agreed timezone.

Community matching searches queued users for directed cycles. It checks skill, specialization, proficiency, shared language, mode, method, blocks, availability, existing bookings, and available coins. The weighted score uses skill (30), timing (20), language (15), style (15), proficiency (10), and interests (10). The engine partitions edges into alternating pairs and checks both complete rounds. Preferred group size is a hard constraint. When no compatible schedule exists, users stay queued. The matcher examines up to 40 waiting users, applies bounds to cycle enumeration and packing, and retains a feasible greedy fallback. Results can be suboptimal in large queues. The lobby polls every 2.5 seconds while queued. Pending proposals expire after three minutes. People who accepted an expired proposal return to the queue.

## Wallet policy and migration

New registrations receive 100 SkillCoins. New paid lessons reserve 10 SC per 15 minutes. The available balance excludes those reservations. Both participants confirm completion before the dispute window starts. The server transfers the reservation after the window on the next authenticated API request. A dispute freezes the funds for moderation. Admins can return all or part of a reservation to the learner and pay the remainder to the trainer. The demo grant is for demo mode only. SkillCoins have no monetary value.

Stop SkillLoop 2.0 and copy the existing `db.json` to a safe backup before startup. Point `DATA_DIR` to the directory containing the working copy. The 3.0 server retains existing balances, scrypt password hashes, skills, sessions, exchanges and ledger rows. It adds missing queue and audit collections. Pre-existing bookings without escrow keep their original completion policy, including free reciprocal exchanges and one-credit-per-minute paid sessions. New registrations alone receive the 100-SC welcome grant. Legacy completed sessions lack a timestamp suitable for period rankings, so they remain in history without contributing to the weekly or monthly totals. The standalone SQLite files under `src/` are retained from the original archive. The supported entry point is `server.js` with `db.json`.

## API

All paths are relative to `/api/`. Login and registration accept a JSON POST and return a bearer token. Send `Authorization: Bearer <token>` to authenticated endpoints. `public/app.js` contains the client payloads.

| Method and path | Purpose |
| --- | --- |
| POST `register`, `login`, `logout` | Account and session lifecycle |
| GET `state` | Account, suggestions, queue, exchanges, sessions, wallet, roadmap and notifications |
| POST `profile` | Save skills, preferences and dated intervals |
| POST `queue` | Join with filters or cancel with `{"action":"cancel"}` |
| POST `exchange`, `respond`, `cancelExchange` | Request direct teaching, respond to any proposal, or cancel remaining commitments |
| POST `book`, `session` | Book an accepted teaching link, update details, confirm or cancel |
| POST `message`, `review`, `dispute` | Exchange discussion, learner evaluation and fund freeze |
| POST `resolveDispute`, `moderate` | Administrator dispute resolution and report handling |
| POST `roadmap`, `milestone`, `assessment` | Learning plan and reflection |
| POST `report`, `block`, `read`, `demoTopUp` | Community safeguards, notifications and demo credit |

## Configuration, backups, and deployment

| Variable | Default | Behavior |
| --- | --- | --- |
| `PORT` | 3000 | HTTP port |
| `DEMO_MODE` | off | Set to 1 to enable demo data and grants |
| `DATA_DIR` | `./data` or `./demo-v2-data` | Store path. Use different directories for regular and demo runs |
| `DISPUTE_HOURS` | 24 | Payout window, clamped to 1–168 hours |
| `GEMINI_API_KEY` | unset | Optional server-side roadmap generation |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model for configured Gemini requests |
| `UPSTASH_REDIS_REST_URL` | unset | Optional Upstash/Vercel Redis REST URL (`KV_REST_API_URL` also supported) |
| `UPSTASH_REDIS_REST_TOKEN` | unset | Optional Upstash/Vercel Redis REST token (`KV_REST_API_TOKEN` also supported) |
| `REDIS_KEY` | `skillloop:db` or `skillloop:demo:db` | Redis key storing the JSON state |

PowerShell does not load `.env.example` automatically. Set values using `$env:NAME = 'value'`. The Gemini integration sends the requested skill, proficiency, style and goal to Google. Use nonsensitive prompts. When Gemini is unavailable the plan uses a labeled local template. Live Gemini was not tested.

Single-process JSON writes use a temporary file and atomic rename. Stop the server before backup or restore. Copy the complete data directory and restrict its permissions. Run one replica with a persistent data mount and terminate HTTPS at your hosting proxy. Keep demo data off the regular deployment and check migrated data for legacy public-password demo accounts. The included Dockerfile starts the same application. To provision an admin, stop the server and run `node admin.js your@email.example` with the matching `DATA_DIR`. Restart afterward.

### Deploy on Vercel (Free / Hobby plan)

Vercel serves `public/` statically and routes `/api/*` requests through `api/[...path].js`. Because serverless filesystems are ephemeral, connect a free **Upstash Redis** database (via the Vercel Marketplace Upstash integration or an Upstash account) so `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`) are set in your Vercel project environment variables. Then deploy with `vercel` or by importing the repository in the Vercel dashboard.

New bearer tokens expire after one day. Browser tokens use local storage. Sign-in requests have basic per-process throttling. Keep database files private. Password recovery requires an email workflow and is unavailable. There is no production security audit, multi-replica storage, background job worker, or email delivery.

## Scope and verification

The application includes queued matching with consent, direct requests, session details and discussion, reservations and disputes, progress, rankings, plans and basic administration. Remaining work includes asynchronous scheduling consent, automatic rematching after leaving an active loop, per-skill schedule flexibility and timezone conversion, platform-funded rewards, advanced catalog administration, and richer skill-specific reputation. The moderator can settle a dispute or cancel a pending booking. Participants arrange a replacement through a new booking.

Run `npm.cmd test` to execute the original 2.0 tests plus community and HTTP-handler integration tests. The handler tests exercise the actual request router without opening a socket. Test cases include valid group sizes, odd queues, hard constraints, simultaneous conflicts, duplicate queue entries, consent, escrow, safe meeting URLs, reviews and cancellation.

