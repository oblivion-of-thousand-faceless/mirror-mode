# Mirror_Mode web design system

Version 2 (web). Replaces the phone-only layout of version 1 (docs/DESIGN.md) for the browser. Benchmarked against the WHOOP mobile app (the WHOOP web app is a thin subset), Oura's 2025 Today/Vitals split, Garmin Connect's shared card model, MacroFactor's weight trend and HRV4Training's "usual" band.

## Character
A dark instrument. Calm, dry, precise. Big honest numbers, small grey context. Colour only when it means something. No gradients behind data, no glow, no emoji.

## Information architecture
Four destinations, the same on every screen size:
1. **Today**: the coaches' decision for the day as the headline ("Skip lifting today. Get to bed early."), one sentence why, and the coaches' plan (1–4 tasks with a target). Everything numeric (energy, vitals, trends, timeline) is folded under "Why this plan?".
2. **Calendar**: one cell per day; ✓ green when every task the coaches set was done, ✕ red when one was missed, "…" while the coaches have not closed the day; the picked day shows its tasks.
3. **Body**: distance to the goal as the headline, the weight trend and the muscle map (named muscles are buttons); the forecast and recovery are folded away.
4. **Coach**: the chat. The user only talks; coaches log, plan and tick tasks. Under each message: a live status, then what was actually recorded ("✓ Meal logged").

Principles: the main view shows only state, what the body allows, and the coaches' tasks; exact numbers live behind a fold. The user never fills anything in or ticks anything: coaches set tasks each morning (set_day_tasks) and mark them done or missed (mark_task) from the chat.

## Layout
- **≥ 1000 px:** left rail 76 px; content up to 1040 px (Today 720 px column). No docked chat: Coach is its own tab.
- **< 768 px (phone):** single column, 16 px gutters, bottom tab bar.
- Cards: radius 20–24, no shadows; depth only from surface steps.

## Colour
Surfaces: `bg #0b0e10`, `surface #14191c`, `surface2 #1b2125`, `line #252d32`. Text: `ink #eef2f3`, `muted #8b979d`, `faint #5d686e`.

One quality scale, used everywhere a value is good or bad:
- good `#3cc7b4` · neutral `#f2a93b` · bad `#ef7a5d`.

Domain hues (labels, lines, rings that are not a quality judgement):
- recovery: by quality scale · sleep `#8c93ff` · strain `#4aa3ff` · food `#3cc7b4` · training `#f2a93b` · weight and forecast `#c7a7ff`.

Muscle map: stronger `#2fd3b5`, weaker `#ff5a5f`, holding grey, not trained `#9b8cff`, recovery load `#ff7a12`.

## Type
- System UI font (SF Pro on Apple, Inter elsewhere), `font-variant-numeric: tabular-nums` on every number.
- Scale: hero number 64/600, card number 34/600, title 17/600, body 15, caption 13, label 11 mono uppercase +0.08em.
- Righteous only for the `mirror_mode` wordmark.

## Data visualisation
- **Rings:** 270° arc, rounded caps, stroke 10 (desktop) / 8 (phone), track = surface2, sweep in 700 ms ease-out.
- **Usual band:** for HRV, resting HR, recovery and sleep: 30-day median ± interquartile range as a faint band, daily values as dots, today highlighted; a delta chip "+6 ms vs usual" coloured by quality.
- **Sparklines:** 7 days, 28 px high, no axes, last point emphasised.
- **Weight:** pale dots for weigh-ins, trend line in weight hue, goal as a dashed horizontal line; forecast continues as a dashed line with a widening range cone and 1/3/6-month markers.
- **Bars:** week balance above/below the plan line, good below and bad above.

## Motion
New data fades in 150 ms; rings sweep; numbers do not count up (they must be readable at once). `prefers-reduced-motion` turns everything off.

## Copy
English UI. Dry: numbers, facts, next step. Causes name the real event ("Bed at 00:50, 1 h 33 later than usual").
