# CodeArena visual assets

The landing story uses newly generated, project-specific illustrations. The two
fighters are fictional original designs, not Tekken characters; all environment
art and portal visuals are original, not sourced from The Spark or another game.
The playable Arena itself uses the real application's room, scoring and replay
interfaces. The illustrations are not screenshots or claims of actual product UI.

| Asset | Purpose |
| --- | --- |
| public/art/arena.webp | Mountain courtyard, dusk, copper/stone palette |
| public/art/fighters.webp | Two original competitors, four poses per competitor |
| public/art/portal.webp | Blue dimensional gateway, transparent |
| public/art/command.webp | Retro contest command room |
| public/favicon.svg | Original pixel-style CodeArena mark |

Artwork was generated for this project and packaged as WebP for delivery.
Animation uses Canvas 2D and React with native scroll, no third-party game assets
or external image delivery. User interface icons are local SVG paths.

Fonts: Archivo Variable (OFL-1.1) and IBM Plex Mono (OFL-1.1) from the existing
Fontsource packages. They remain self-hosted.

## v4 combat and console extension

- `public/art/combat-effects.webp`: original generated four-effect sprite sheet.
  The top two regions supply orange and blue auras, the bottom two supply
  opposing energy projectiles. Source regions are individually timed through
  the choreographed scroll code.
- `public/art/training-dojo.webp`: original generated training hall environment.
- `public/fonts/codearena-display.woff`: original 5x7 outline bitmap-inspired
  display typeface authored in this project. Its reproducible source is
  `scripts/create-pixel-font.py`; ordinary reading remains in Archivo.
