# CodeArena — design system v2

## Product direction

CodeArena is a focused competition workspace. It should feel like a real training tool, not a SaaS sales template. The interface is built around operations: creating a round, checking verdicts, comparing standings, studying a replay and planning practice.

No screenshots, logos, application UI or third-party project source have been copied. All interface components and the CodeArena mark were authored for this project. The app uses licensed standard fonts and libraries.

## Visual direction (v4)

The public entrance is a scroll-scrubbed illustrated arcade story. Nine chapters
take the visitor through an original rivalry, fist exchanges, a power-up, opposing
energy projectiles, a final simultaneous strike and a portal into
the CodeArena command center. A brief hold on the action button advances to the
next chapter; keyboard Enter activation, chapter buttons, ordinary scrolling,
reduced motion and a direct Arena shortcut are available. The real competition workspace uses the same arcade identity: a slate/charcoal
console, copper and dusty blue accents, original pixel typography, illustrated
mode panels, participant portraits and segmented meters computed from actual
match points. The post-story page explains formats, training, replay and ranks
with actions navigating to the real screens.

| Token | Value | Application |
| --- | --- | --- |
| Cartridge cream | `#eee5d0` | Workspace |
| Surface | `#f4eddb` | Forms, tables |
| Charcoal | `#191d25` | Landing, navigation |
| Slate | `#343b45` | Command surfaces |
| Ink | `#24272e` | Text and primary controls |
| Muted | `#625e54` | Supporting text |
| Line | `#c9bfa9` | Dividers and input boundaries |
| Copper | `#cf7955` | Landing actions and world accents |
| Dark copper | `#9e4e31` | Accessible accent on light surfaces |
| Dusty blue | `#78a8b8` | Portal and art details |
| Old gold | `#c8a45e` | Chapter/status highlights |
| Success | `#355e4a` | Verified/accepted states |

Use the original CodeArena Display for branding, headings, navigation, buttons,
tabs, badges and status labels. Preload the local WOFF with font-display swap.
Use Archivo Variable (OFL) for paragraphs, tables and form text. Use IBM Plex
Mono (OFL) for numeric data, scores, timers and IDs. Keep pixel art sharp with
pixelated rendering on images and canvas. Fonts are served locally. Spacing steps: 4, 8, 12, 16, 24, 32 and 48px.
Sharp, squared controls and single-border surfaces. No decorative shadows or
glass. See [ASSETS.md](ASSETS.md) for original story art.

## Motion

Use `cubic-bezier(.2,.7,.2,1)` for interactive feedback. Colors and borders
transition in 150 ms. Enabled buttons move up 1 px on hover and down 1 px
on press over 120 ms without changing layout. The selected navigation item
has a 3 px left indicator that scales vertically over 150 ms. Score bars
transition their width over 400 ms as standings change.

Keyboard focus outlines appear immediately. Under `prefers-reduced-motion: reduce`,
disable transitions on elements and their pseudo-elements and omit button movement.

At 800 px and wider the menu toggle switches between a labeled rail and a
66 px icon rail. Remember the desktop preference when storage is available.
Below 800 px, open the same navigation as a modal drawer over the workspace.
Keep focus inside until dismissed and restore focus to the toggle on close.
Both grid and drawer transitions take 200 ms and respect reduced motion.

## Behavior and accessibility

- Actual room settings drive the difficulty ladder, not a decorative chart; completed rounds show real replay data.
- Stable navigation, structured form labels, accessible icon-only controls, visible keyboard focus and text status descriptions.
- Native details disclosure for optional topics. Mobile navigation has five explicit destinations. Tables may scroll inside their own containers.
- Screen-wide scroll is avoided at narrow breakpoints; panels collapse to one column. Reduced-motion preferences suppress transitions.
- No generic promotional cards, invented user metrics, copied screenshots, or decorative UI glow. Art is reserved for the landing story and its transition.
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
