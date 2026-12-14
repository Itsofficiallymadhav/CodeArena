# CodeArena

Independent competitive programming practice rooms. Create a 2–4 player room, choose a rating range and contest format, share the code, and submit solutions on Codeforces. A separate offline simulation allows anyone to exercise the full scoring interface without calling Codeforces.

## Run locally

Node.js 22.13+ (built-in SQLite).

```sh
npm install
npm run build
npm start
```

Open http://127.0.0.1:31951. For development, run npm run server and npm run dev in separate terminals.

## Features

- Lockout and classic scoring, 3–8 problems, 5–90 minute rounds, configurable difficulty bounds.
- Mutually unsolved problem selection based on each player's accepted Codeforces history. Unique contest/index IDs prevent name collisions.
- Server-side scoring uses submission creation time and ID to break same-second claims. Earlier pending verdicts block premature claims. Live submissions are reconciled on refresh and every 20 seconds; after a 30-second grace period the result can finalize once relevant verdicts settle.
- Room-scoped Socket.IO broadcasts, server-issued access tokens and host-only starting.
- SQLite WAL persistence of room settings, participants, problem selections and scores; refresh/restart recovery.
- Explicit offline demo, post-contest summary and JSON result export.

## Architecture

React/TypeScript UI → Express REST + Socket.IO → scoring engine + SQLite. Public Codeforces API calls are globally serialized with a 2.1-second interval, in-flight deduplication, a one-hour problem catalog cache and paginated submission history. Each server event is scoped to an authorized room.

The application was implemented independently in this repository, inspired by the general lockout format and public Codeforces API documentation. No complete existing application or baseline source files were copied. Standard dependencies retain their respective licenses. Codeforces is an independent external service; this is unofficial.

## Verification

```sh
npm test
npm run benchmark
```

6 automated cases cover problem selection, deterministic lockout, pending verdicts, classic scoring, room authorization, persistence and live/demo isolation. Initial local benchmark: 20 simultaneous socket connections subscribed to one simulated contest, 16 score changes, 320/320 event deliveries, p50 1.149 ms, p95 2.579 ms (local loopback, in-memory SQLite, no external API in benchmark). These are development measurements, not production or external API performance. The external API client was separately checked against the real Codeforces catalog (11,585 problems) and the seven-day submission history of a public practice handle (15 submissions at the time of testing). A complete live contest with independent participants is still to be exercised.

## Limits

- Handles are user-declared, not verified ownership; intended for practice with friends.
- Live mode depends on the public Codeforces API. Code is submitted and judged on Codeforces, not executed by this service.
- SQLite is a local single-process database; PostgreSQL, rate limits for public clients, HTTPS/authentication, and multi-instance deployment are future work. Do not expose the development server publicly.
- Demo uses real problem links and simulated verdicts, never generated live results.
