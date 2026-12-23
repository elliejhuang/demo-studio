# Demo Studio

## Design work: read the rules first

Before any UI, layout, colour, spacing or motion change, read `~/Desktop/Design/Inspiration/checks/jaezen/RULES.md` (J1–J27 from the Jaezen recordings, D1–D18 from Demo Studio work). The full research is in `~/Desktop/Design/Inspiration/checks/jaezen/ref/reports/`. Do not re-run reference research that is already there; add to it instead.

When Ellie points at her Design / Inspiration folder (`animations/`, `design:ui/`), look in `rules/jaezen/` first: the rules and reports are the distilled version of it.

Checks that lock the look: `npm run test:polish`, `npm run test:ramp`, `npm run test:feel`, `npm run test:panel`, `npm run test:style2` (in `editor/`). Her checker: `node ~/Desktop/Design/Inspiration/checks/jaezen/check-ui-rules.mjs <url>`.

Do not loosen a frozen threshold to get a pass. If a check changes because she asked for a different design, say which check and why.
