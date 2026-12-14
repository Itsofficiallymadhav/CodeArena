# CodeArena

**Independent multiplayer competitive programming workspace.** Create a contest from archived Codeforces problems, race friends in Lockout or Classic mode, review submission history, and generate a personal training plan. This is an original implementation of the general practice-room idea, with no inherited application source code.

## Start in under a minute

Requires Node.js 22.13+ (Node's built-in SQLite). Tested locally with Node 26.

```sh
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:31951**. To keep a local preview running after the terminal command exits, use `npm run preview:local` after building. If the browser shows a connection error, run this command again; it checks the health endpoint before starting a new process. Logs are stored in `data/preview.log`. Choose **Try demo** to exercise scoring, delayed judging, standings, results, replay and the audit log without external dependencies. For live play, create with a public handle and share the room code; participants submit solutions on the original Codeforces problem pages.

For development run `npm run server` and `npm run dev` in separate terminals. `PORT`, `HOST`, and `ARENA_DB` support an alternative bind address and persistent storage location; default is local loopback and `data/arena.sqlite`.

## What it does

- 2–4 participant casual rooms, two formats, 3–8 problems, 5–90 minute contests, rating ladder and optional topic constraints.
- Fair problem selection excluding previously accepted solves across all players; only finished contests, distinct problem identities and names.
- Deterministic server-side scoring, pending-verdict handling, ordered submission ledger, room-scoped Socket.IO broadcasts, incremental and periodic full reconciliation.
- Verified 1v1 ranked duels with one-use profile proof, expiring sessions, atomic Elo updates and persistent account match history.
- Live read-only spectator links, rotation and access revocation, room reconnect/resume, exportable results.
- Interactive score-time replay, per-problem topics after finalization, submission accuracy, immutable ordered submission IDs and revisioned audit log.
- Personalized practice planner using 90-day topic evidence, recency decay and Bayesian smoothing heuristic; full accepted history excluded; a suggested focus room can be opened from the plan.
- Original responsive UI with self-hosted licensed fonts, keyboard-accessible controls, honest data displays, no AI-generated decoration.

## Technical stack

React, TypeScript, Vite, Node.js, Express, Socket.IO, SQLite WAL, Codeforces REST API. See [architecture and tradeoffs](docs/ARCHITECTURE.md) and [design system](DESIGN.md).

## Evidence

```sh
npm test
npm run benchmark
# Optional real network smoke check (public, read-only API; no code submission):
npm run smoke:live -- PUBLIC_HANDLE_1 PUBLIC_HANDLE_2
```

| Check | Result |
| --- | --- |
| Automated tests | 20 passing (selection, scoring, identity, persistence, retry, replay, ranked finalization, spectator isolation and API behavior) |
| Local multi-room benchmark | 100 connected clients across 10 independent rooms |
| Score writes / delivery | 160 simulated submissions persisted; 1,600/1,600 expected deliveries; zero cross-room deliveries |
| Local latency | 7.566 ms p50; 9.616 ms p95; 13.485 ms p99 |
| Local write throughput | 997.1 score updates/sec in the measured 160.46 ms window |
| Real Codeforces integration | Retrieved 11,585 finished-contest catalog problems and 141 public submissions; generated six practice recommendations across 15 observed topics; real two-handle room start and real read-only submission synchronization succeeded |
| Dependency audit | 0 known advisories reported by npm audit after compatible upgrades |
| Browser verification | desktop lobby, delayed-verdict demo, results replay, real-data Training Lab; 390px layout check with no page overflow |

Benchmark executed on local loopback with on-disk SQLite WAL, ten concurrent room writes per wave and ten subscribed clients per room. Simulated verdicts, no external API latency in benchmark; no production traffic or actual users claimed. Re-run results vary by machine. Live API smoke checks are separate from the benchmark.

## Packaging

A CI workflow checks Node 22 and 24 builds, tests and benchmark on GitHub pushes/PRs. A multi-stage Dockerfile is provided for portable builds (Docker was not available in this workspace, so the image has not been built here).

```sh
docker build -t codearena .
docker run --rm -p 127.0.0.1:31951:31951 -v codearena-data:/app/data codearena
```

Keep local use on loopback. Before public deployment, configure TLS, storage backups, deployment-wide limits and abuse monitoring; see the architecture limitations. Code is submitted and judged on Codeforces, not executed by CodeArena.

## Credits and independence

Inspired by general competitive programming lockout formats and the public [Codeforces API documentation](https://codeforces.com/apiHelp). Standard open-source dependencies and fonts retain their respective licenses. Design-reference repositories and how their guidance was applied are documented in [DESIGN.md](DESIGN.md). No third-party application source was copied. CodeArena is unofficial and not affiliated with Codeforces.
