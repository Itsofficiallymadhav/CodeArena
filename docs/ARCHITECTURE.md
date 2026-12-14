# Architecture and engineering decisions

## Data path

```mermaid
flowchart LR
    W[React TypeScript workspace] -->|REST / token| A[Express application]
    A -->|room-scoped updates| W
    A --> S[Socket.IO room router]
    S --> W
    A --> D[(SQLite WAL)]
    A --> E[Deterministic scoring engine]
    A --> P[Practice planner]
    A --> Q[Bounded Codeforces request queue]
    Q --> CF[Public Codeforces API]
    J[Persisted due-time scheduler] --> Q
    J --> D
```

## Room state machine

```mermaid
stateDiagram-v2
    [*] --> Lobby
    Lobby --> Active: host starts after fair selection
    Active --> Review: scheduled deadline
    Review --> Review: pending verdict or changed snapshot
    Review --> Finished: two matching full snapshots and no pending verdicts
    Active --> Finished: explicit demo finish or demo timeout
```

- The server owns start and end timestamps. Submit times are in the half-open interval [start, end). The client never declares accepted verdicts in live mode.
- Problems use contest ID and index; duplicate names and previously accepted aliases are excluded. The selection cost encourages a rating ladder and topic diversity. Only finished-contest catalog entries are admitted.
- The scoreboard groups eligible submissions per problem, sorts by creation time and ID and computes claims. An unresolved earlier verdict blocks a later accept from taking a lockout claim. Classic awards a problem once per participant; ranks share ties.
- Solo Codeforces party membership is checked; team submissions do not count. A previously accepted submission outside the room window does not score.
- A ranked room includes exactly two verified handles. Elo starts at 1200 (independent of Codeforces rating), K=32, zero-sum integer delta, shared first rank is a draw. Ratings and finalized room are committed in one SQLite transaction. A composite primary key prevents repeat rating changes. This is a local practice rating, not an anti-cheat system.

## Storage

| Table | Role |
| --- | --- |
| rooms | Versioned settings, membership capability hashes, state and next due time |
| submissions | Immutable submission identity plus mutable verdict, composite room/submission key and time index |
| room_events | Revision-indexed event journal for creation, joining, synchronization and finalization |
| accounts | Verified handles and local Elo summary |
| sessions | Hashed expiring account access tokens |
| oidc_identities | Stable Codeforces subject linked uniquely to an existing Arena handle |
| challenges | Retained legacy proof table; default production routes disabled |
| memberships | Indexed account-to-room archive |
| rating_changes | Idempotent per-account/per-round rating ledger |

The normalized submission ledger is merged rather than replaced, so a transient API gap cannot erase a known result. A transaction updates room metadata, submissions, event record and, when final, rating changes. Optimistic revision checks reject stale writes, WAL mode allows durable commits, and old v1 rooms migrate their embedded submissions and raw bearer tokens into the new schema.

The replay reconstructs final adjudicated score frames from submission times. It is deliberately distinct from the poll event journal: the former shows chronological solves, while the latter records when the service reconciled or changed state.

## Integration and resilience

- One in-process queue spaces the starts of public Codeforces requests by at least 2.1 seconds (public API documentation calls for at least 2 seconds). Identical in-flight URLs coalesce; catalog is cached one hour; personal plans ten minutes; retries use exponential delay on transient failures.
- Active rooms have persisted next-sync times. The scheduler checks due rooms, runs incremental scans with a 120-second overlap, includes earlier pending verdicts, and performs a full contest-window scan at least every five minutes and during final review.
- After the deadline and 30-second grace period, two consecutive identical complete snapshots with no pending verdicts are required. API failure leaves the result in review and backs off up to 120 seconds. No invented fallback verdicts. Delayed external rejudging after finalization is a known limitation.
- Room membership tokens and spectator links are random 192-bit capabilities, hashed before storage; socket joins validate membership. Spectators can read but not mutate; rotation disconnects previous spectators. Codeforces OpenID Connect uses the authorization-code flow with server-side client authentication, one-use browser-bound state, strict HS256 identity-token signature and claim validation, and a short-lived HttpOnly completion cookie. Provider tokens are discarded; verified subjects are linked atomically to existing local accounts. No user password, personal API key or public profile edit is requested.
- Account sessions last seven days; room access is a separate capability. Verified participants can rotate their room token after signing in. API limits, request size bounds, CSP and no-store API responses reduce local abuse; public deployment still needs TLS, real deployment-wide rate limiting, monitoring, backups and abuse prevention.

## Practice planner

The planner uses public submission history and finished-contest problems. It aggregates unique attempted problems over 90 days; final accepted state is tracked per problem, then each topic accumulates exponentially decayed evidence (half-life 30 days). The UI reports the observed solve rate (unique solved / attempted rated problems, with a small-sample annotation). The internal confidence-adjusted recommendation score is:

`(weighted_solved + 2) / (weighted_attempted + 4)`

This Beta(2,2)-inspired prior prevents overconfident estimates after one attempt. A ranking cost combines distance from target difficulty, under-practiced/lower-scoring topic evidence, topic repetition and previously attempted unsolved problems. It recommends six mutually distinct unsolved problems across warm-up, focus and stretch. All accepted history (not just 90 days) is excluded. It is an interpretable heuristic, not a learned predictor.

## Scope and limitations

- SQLite intentionally suits an independent single-process portfolio deployment. Multiple workers need shared SQL storage, distributed scheduling, and a Socket.IO adapter/queue with cross-process rate limiting, rather than simply launching several instances.
- No code-execution sandbox: the actual judge is Codeforces. No authentic two-person ranked contest was staged in our testing; rank finalization is exercised through a mocked API. All demo submissions and benchmark events are simulated, explicitly labeled, and excluded from rankings.
- OAuth requires a registered app and an exact callback URI. OAuth state and handoff tickets are intentionally process-local; a server restart invalidates pending logins. Stable subjects are linked to existing handles; a subsequent handle rename returns a conflict instead of silently merging accounts. Alias migration and alternate-account detection are future work.
