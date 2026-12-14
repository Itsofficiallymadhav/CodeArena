# CodeArena — design system v2

## Product direction

CodeArena is a focused competition workspace. It should feel like a real training tool, not a SaaS sales template. The interface is built around operations: creating a round, checking verdicts, comparing standings, studying a replay and planning practice.

No screenshots, logos, application UI or third-party project source have been copied. All interface components and the CodeArena mark were authored for this project. The app uses licensed standard fonts and libraries.

## Tokens

| Token | Value | Application |
| --- | --- | --- |
| Paper | `#f1f0e9` | Workspace |
| Surface | `#fdfcf6` | Forms, tables |
| Rail | `#202f32` | Navigation, clock/configuration |
| Ink | `#26312f` | Text and primary action |
| Muted | `#626b65` | Supporting text |
| Line | `#d6d7cd` | Dividers and input boundaries |
| Accent | `#ad452b` | Selection and important actions |
| Success | `#306948` | Verified and accepted states |
| Player series | `#b64f30`, `#305e81`, `#376a4b`, `#87632d` | Replay and standings |

Archivo Variable (OFL) for natural typography; IBM Plex Mono (OFL) only for measured data, timers, IDs and numbers. Fonts served locally using Fontsource. Display tracking limited to approximately −0.04em. Consistent spacing steps: 4, 8, 12, 16, 24, 32 and 48px. Controls use 4–5px corners; surfaces have a single border, no decorative glow or gradient.

## Behavior and accessibility

- Actual room settings drive the difficulty ladder, not a decorative chart; completed rounds show real replay data.
- Stable navigation, structured form labels, accessible icon-only controls, visible keyboard focus and text status descriptions.
- Native details disclosure for optional topics. Mobile navigation has five explicit destinations. Tables may scroll inside their own containers.
- Screen-wide scroll is avoided at narrow breakpoints; panels collapse to one column. Reduced-motion preferences suppress transitions.
- No generic promotional cards, invented user metrics, copied screenshots, sparse marketing badges, glow, or ornamental illustrations.
- Explicit loading, error, empty and demo states. Demonstration submissions are identified as simulations and excluded from real rankings.
- No player tags are revealed during a contest (except intentionally selected topic filters). Read-only spectator access is visible.

## Reference repositories actually consulted

The following repositories were downloaded outside the application source tree and used as design documentation, not copied into the application.

| Source | Specific design decision |
| --- | --- |
| [Awesome Design](https://github.com/gztchan/awesome-design) | Typography, restrained color, brand consistency and user-testing considerations |
| [Open web design resources](https://github.com/oscarotero/awesome-design) | Hierarchy, component-gallery approach, contrast and recognizable interaction patterns |
| [USWDS documentation](https://github.com/uswds/uswds-site) | Discrete spacing and typography tokens, predictable responsive structure, accessible controls |
| [30 Seconds of CSS](https://github.com/Chalarangelo/30-seconds-of-css) | Reviewed focus-within and responsive sidebar concepts; CSS implemented independently |
| [Taste Skill](https://github.com/Leonxlnx/taste-skill) | Equal edges, real functional product UI, no generic feature-grid landing |
| [Impeccable](https://github.com/pbakaus/impeccable) | Contrast, spacing rhythm, loading/error/empty states, restrained chart and icon treatment |
| [Awesome DESIGN.md](https://github.com/VoltAgent/awesome-design-md) | Maintained explicit system rules; no copied brand-specific system |
| [Meng To Skills](https://github.com/MengTo/Skills) | Product-focused design and visual critique |
| [No AI Slop](https://github.com/petergyang/no-ai-slop) | Concise and direct interface copy |

The supplied design-principles repository was not retrievable; the verified documentation above provided alternatives. No third-party design tooling is needed to build or run CodeArena.
