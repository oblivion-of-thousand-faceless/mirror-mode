# Mirror Mode for iPhone: design system

## Idea
One place to talk, one look at the day. The agents do the bookkeeping, so the screens never ask for input: no checkboxes, no steppers, no forms. Everything on screen is a result of something the user said or a sensor measured, and every element can be questioned ("Ask about this").

## Principles
1. **Decision first.** The first thing on screen is a sentence a person can act on. Numbers support it and come second.
2. **One accent per theme.** Colour marks what matters now. Everything else is neutral.
3. **Numbers have presence.** Big condensed numerals, small quiet labels.
4. **Depth from light, not from lines.** A slow gradient behind the content, translucent tiles, hairline edges.
5. **Honest states.** Estimated, missing and stale data look different from measured data, and say so in words.
6. **No guilt.** A missed day is neutral. Red is only for something broken or risky.

## Layout
- Three tabs: **Today**, **Coach**, **You**. Coach is the middle and the widest target. The input bar (voice, camera, text) is also reachable from Today, because talking is the whole product.
- 4 pt grid, 20 pt side margin, 12 pt gap between tiles, tile radius 24, continuous corners.
- Tiles come in three sizes: full width, half, and tall half. A screen has at most one full-width hero.
- Minimum tap target 44 × 44 pt.

## Type
System font only (no licensing, full Dynamic Type, every alphabet):
- Hero sentence: 34 bold, tight tracking, wraps up to 3 lines
- Numerals: condensed width, bold, 44 in heroes, 34 in tiles
- Title 20 semibold, body 17, secondary 15, label 12 semibold
- Text styles scale with Dynamic Type; at accessibility sizes half tiles stack to full width

## Themes
Every theme defines the same tokens: `background` (gradient stops), `surface`, `surfaceRaised`, `stroke`, `ink`, `inkSoft`, `accent`, `accentInk`, `good`, `caution`, `risk`. Text on `surface` is at least 4.5:1, and accent text at least 4.5:1 on its own fill.

| Theme | Scheme | Feeling | Accent |
|---|---|---|---|
| Ember | dark | warm glow on near-black | burnt orange |
| Tide | dark | deep water, calm | ice blue |
| Moss | dark | forest at night | lime |
| Paper | light | morning light, warm white | terracotta |

Theme is changed by talking ("make it lighter") or in You → Appearance, with a live preview.

## Motion
- Springs of 0.35 s, no bounce on data. Rings and bars fill once when they first appear.
- The background gradient drifts slowly; it stops with Reduce Motion and in Low Power Mode.
- Haptics: light on send, success when something was really saved.

## Components
Hero decision, plan row (read only), ring, segment bar, sparkline with the usual range as a band, year grid, body map, message bubble, live step line, receipt ("Meal logged · 640 kcal"), composer, empty state with an example sentence.

## Receipts instead of forms
When agents save something, the chat shows a receipt with what was understood. A wrong one is fixed by saying so ("it was two eggs, not three") or with Undo. That is the only button that changes data.
