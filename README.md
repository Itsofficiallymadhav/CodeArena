# CodeArena

**Independent multiplayer competitive programming workspace.** Create a contest from archived Codeforces problems, race friends in Lockout or Classic mode, review submission history, and generate a personal training plan. This is an original implementation of the general practice-room idea, with no inherited application source code.

## Start in under a minute

Requires Node.js 22.13+ (Node's built-in SQLite). Tested locally with Node 26.

```sh
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:31951**. To keep a local preview running after the terminal command exits, use `npm run preview:local` after building. If the browser shows a connection error, run this command again; it checks the health endpoint before starting a new process. Logs are stored in `data/preview.log`. The default entrance is an original nine-chapter pixel-art story. Use **Enter Arena** to bypass the story, or use **Launch working demo** in the product section. From the workspace choose **Try demo** to exercise scoring, delayed judging, standings, results, replay and the audit log without external dependencies. For live play, create with a public handle and share the room code; participants submit solutions on the original Codeforces problem pages.

For development run `npm run server` and `npm run dev` in separate terminals. `PORT`, `HOST`, and `ARENA_DB` support an alternative bind address and persistent storage location; default is local loopback and `data/arena.sqlite`.

## Enable Sign in with Codeforces (one-time operator setup)

Casual play and Training Lab use the public API and work without OAuth credentials.
Ranked accounts use Codeforces’ official OpenID Connect sign-in; no changes to
the user's college/Organization, personal API key or password are needed.

1. As the operator, open [Codeforces API settings](https://codeforces.com/settings/api).
2. Choose **Add OAuth app**, not Add API key. Name it CodeArena and register the exact redirect URI:
   `http://127.0.0.1:31951/api/auth/codeforces/callback`.
3. In your normal system terminal from this project, run:

   ```sh
   npm run oauth:setup
   npm run preview:restart -- Official_Madhav
   ```

   Enter the OAuth app client ID and secret when prompted; the secret is hidden
   and stored only in the git-ignored, owner-readable local configuration.
   Never share it in chat or paste it into client-side code.
4. Open `http://127.0.0.1:31951/#account`, click **Sign in with Codeforces**,
   authorize on Codeforces and return to CodeArena.

Existing verified accounts, Elo, history and sessions are preserved. Users who
previously used the profile-edit verification can safely restore their original
Organization (or clear it if it was previously blank). That verification route
is disabled by default. The new account flow is tested with signed mock
identity tokens; a real OAuth round trip requires the registered app.

For deployment, set `CF_OIDC_CLIENT_ID`, `CF_OIDC_CLIENT_SECRET`, and
`CF_OIDC_REDIRECT_URI` server-side; register the exact HTTPS callback URL on
the production domain. OAuth must use the same origin for the browser and
callback, so develop sign-in through the Express preview, not Vite's separate
origin. Protect the secret, SQLite volume, and deployment transport.

## What it does

- 2–4 participant casual rooms, two formats, 3–8 problems, 5–90 minute contests, rating ladder and optional topic constraints.
- Fair problem selection excluding previously accepted solves across all players; only finished contests, distinct problem identities and names.
- Deterministic server-side scoring, pending-verdict handling, ordered submission ledger, room-scoped Socket.IO broadcasts, incremental and periodic full reconciliation.
- Verified 1v1 ranked duels with official Codeforces OAuth sign-in, expiring sessions, atomic Elo updates and persistent account match history.
- Live read-only spectator links, rotation and access revocation, room reconnect/resume, exportable results.
- Interactive score-time replay, per-problem topics after finalization, submission accuracy, immutable ordered submission IDs and revisioned audit log.
- Personalized practice planner using 90-day observed solve rates and separate recency-decayed, Bayesian-smoothed recommendation priorities; full accepted history excluded; a suggested focus room can be opened from the plan.
- Original responsive UI with self-hosted licensed fonts, keyboard-accessible controls, honest data displays, and a scroll-driven illustrated story. See ASSETS.md for visual asset provenance.

## Technical stack

React, TypeScript, Vite, Node.js, Express, Socket.IO, SQLite WAL, Codeforces REST API. See [architecture and tradeoffs](docs/ARCHITECTURE.md) and [design system](DESIGN.md).

## Evidence

```sh
npm test
npm run benchmark
# Optional real network smoke check (public, read-only API; no code submission):
npm run doctor:live -- PUBLIC_HANDLE
npm run smoke:live -- PUBLIC_HANDLE_1 PUBLIC_HANDLE_2
```

| Check | Result |
| --- | --- |
| Automated tests | 40 tests passed (20 baseline, 4 story, 5 upstream error, 7 OAuth, 4 scoring audits); production build passed. OAuth tests use signed mock provider identity tokens including an HTTP callback and session exchange. Live provider authorization is distinct from these automated tests. |
| Local multi-room benchmark | 100 connected clients across 10 independent rooms |
| Score writes / delivery | 160 simulated submissions persisted; 1,600/1,600 expected deliveries; zero unexpected deliveries; 1,760 correct score snapshots (HTTP + socket); 10 final replays reconciled |
| Local latency | 8.096 ms p50; 14.082 ms p95; 24.589 ms p99 |
| Local write throughput | 850.0 score updates/sec in the measured 188.23 ms window |
| Real Codeforces integration (15 Dec 2026) | Retrieved 11,591 finished-contest problems and 141 public submissions; fresh in-memory HTTP backend verified 15 topic solve rates, 38/39 recently attempted rated problems (60 judged submissions) and 6 recommendations. Live two-handle room loaded 3 problems and public submission synchronization succeeded, 6 API calls with 0 retries or failures. No authentic solutions were submitted. |
| Dependency audit | 0 known advisories reported by npm audit after compatible upgrades |
| Browser verification | baseline: desktop lobby, delayed-verdict demo, results replay, real-data Training Lab; 390px layout check with no page overflow. Redesign: browser verified both power-ups, both projectiles, final contact, portal, new arcade workspace and mode selection. 390px Training Lab has no horizontal overflow. The restricted preview previously failed on upstream DNS after two browser clients joined a real room; restarting from the normal Mac terminal resolved that condition. The user-provided restart output verifies fresh practice and the separate real-room smoke check, not an authenticated solution submission. |

Latest benchmark (15 Dec 2026) executed on local loopback with on-disk SQLite WAL, ten concurrent room writes per wave and ten subscribed clients per room. Simulated verdicts, no external API latency in benchmark; no production traffic or actual users claimed. Re-run results vary by machine. Live API smoke checks are separate from the benchmark.


### Troubleshoot real Codeforces connectivity

The app does not require a Codeforces password or API secret to read public
profiles, problems and submission history. A connected Arena socket only
indicates that your browser can reach the local Arena server; it does not prove
that the server has outbound access to Codeforces.

Run the production-client read-only diagnostic in the environment where the
Arena server will run:

```sh
npm run doctor:live -- PUBLIC_HANDLE
```

It prints the stage and categorized error (DNS, network access, timeout, rate
limiting, invalid handle, or upstream response). DNS or outbound access must be
restored for live practice and contests. Use the normal system terminal and the
network configured by your operator; do not circumvent access controls. Restart
the server after updating backend files. The browser preview can load newly built
frontend assets from an older process, but backend changes require a restart.

After the doctor succeeds, replace an old preview process from the normal
system terminal and verify a fresh real practice plan in one command:

```sh
npm run preview:restart -- PUBLIC_HANDLE
```

Optionally pass a second public handle to also run the live-room smoke test:
`npm run preview:restart -- HANDLE1 HANDLE2`. The script checks network and
socket permissions before stopping anything, verifies the existing listener
belongs to this repository, sends a graceful termination only, and preserves
the SQLite database.

After the doctor succeeds, use `npm run smoke:live -- HANDLE1 HANDLE2` for a
separate in-memory non-demo start and public submission synchronization check.
Neither diagnostic submits a solution to Codeforces. Demo mode remains
explicitly simulated and never supplies fallback data to real rooms.

## Packaging

A CI workflow checks Node 22 and 24 builds, tests and benchmark on GitHub pushes/PRs. A multi-stage Dockerfile is provided for portable builds (Docker was not available in this workspace, so the image has not been built here).

```sh
docker build -t codearena .
docker run --rm -p 127.0.0.1:31951:31951 -v codearena-data:/app/data codearena
```

Keep local use on loopback. Before public deployment, configure TLS, storage backups, deployment-wide limits and abuse monitoring; see the architecture limitations. Code is submitted and judged on Codeforces, not executed by CodeArena.

## Credits and independence

Inspired by general competitive programming lockout formats and the public [Codeforces API documentation](https://codeforces.com/apiHelp). Standard open-source dependencies and fonts retain their respective licenses. Design-reference repositories and how their guidance was applied are documented in [DESIGN.md](DESIGN.md). No third-party application source was copied. CodeArena is unofficial and not affiliated with Codeforces.


## Railway deployment (single service)

Deploy this repository from GitHub as a Dockerfile-based service. The image
contains the built React app, original public artwork and the Node.js API.
Use one replica: the SQLite database, match scheduler and Socket.IO room state
are intentionally local to that process.

- Attach one persistent volume at `/app/data`; set `ARENA_DB=/app/data/arena.sqlite`.
- Set `HOST=0.0.0.0` and let Railway supply `PORT`.
- Railway volumes are mounted as root. If using the image's non-root default,
  set the documented Railway service variable `RAILWAY_RUN_UID=0` to allow
  writes to the mounted volume; do not expose the database on the public web.
- Set the health check path to `/api/health` and generate an HTTPS domain.
- OAuth is optional for casual use. For public sign-in, register a separate
  Codeforces OAuth application for the exact public HTTPS callback
  `/api/auth/codeforces/callback`. Set the three `CF_OIDC_*` variables as
  private service secrets. Do not upload local data or credentials.
- Verify guest/demo, real public practice and multiplayer sync after deployment.
  Free-plan sleep and resource quotas may affect availability.
