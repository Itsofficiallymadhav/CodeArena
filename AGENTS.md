# Project conventions

- Keep the interface focused on working room controls, problems, and scoreboards.
- Follow DESIGN.md; avoid decorative glows, generic marketing cards, gratuitous badges and dense uppercase labels.
- Keep the scoring engine pure; clients never submit live-mode points, and API data determines claims.
- Preserve per-room membership authorization and distinguish demo from live data.
- Record only measured benchmarks. Label simulated and real network results separately.

- Keep each external API call within the serialized rate-limit queue; do not use fake live fallback results.
- Preserve normalized submission and rating ledgers, revision checks and atomic finalization.
- Test delayed judging, failed external calls and room recovery alongside happy paths.
- Mark local simulations, real API verification and production claims distinctly.

- Follow the approved task scope and keep changes focused.
- Update DESIGN.md in the same change when approved visual or interaction requirements change the design system.
