# Mirror_Mode design system

Version 1. Applies to the iPhone app (SwiftUI). Benchmarked against WHOOP (dark base, three headline numbers), Bevel (muscle map, coach memory), Gentler Streak (calm instead of scores) and ChatGPT / Claude (voice and text in one composer).

## Character
A dark instrument, not a fitness circus. Calm, dry, precise. Colour appears only when it means something. The app speaks in numbers, without praise and without moralising.

## Colour (dark only)
| Token | Hex | Meaning |
|---|---|---|
| `bg` | #0C0F11 | background |
| `surface` | #161B1E | card, coach bubble |
| `surface2` | #1D2327 | track, pressed cell |
| `line` | #262E33 | dividers, outlines |
| `ink` | #EEF2F3 | primary text |
| `muted` | #8B979D | captions, time, sources |
| `userBubble` | #22324F | the user's message |
| `load` | #F2A93B | training load, main action (mic), in progress |
| `deficit` | #3CC7B4 | calorie deficit, done, online |
| `surplus` | #EF7A5D | calorie surplus, error |
| `sleep` | #8C93FF | sleep |
| `mind` | #C7A7FF | mind, mood, motivation |

Coach colours: orchestrator `ink`, gym `load`, food `deficit`; new coaches get `mind`, `sleep`, `surplus` in turn. Red, yellow and green never appear together.

## Type
- **Righteous** (OFL): the `mirror_mode` wordmark and screen titles only.
- **SF Pro** (system): all interface text. 17 body, 15 secondary, 13 captions, 11 labels.
- **SF Mono**: source and speaker labels (`ORCHESTRATOR`, `GYM COACH`), uppercase, +0.8 tracking, 10–11 pt.
- Numbers always use `monospacedDigit()`.

## Shape
- Radii: bubble 20 (6 on the author's corner), card 18, composer 22, pills fully round.
- Spacing on a 4 pt grid. Screen margins 16, between messages 10, between groups 16.
- No shadows. Depth comes only from `bg` → `surface` → `surface2`.

## Motion
- New message: rises 8 pt and fades in, spring 0.35.
- Processing step: `load` spinner turns into a `deficit` check with a soft haptic.
- Voice recording: the send button grows up to 1.15× and a ring pulses with input level.
- Reduce Motion turns off everything except colour changes.

## Chat screen
1. Header: `mirror_mode` wordmark (Righteous 22) on the left, laptop connection dot on the right (`deficit` online, `load` connecting, `surplus` offline). Tapping the wordmark opens connection settings.
2. Feed: user bubbles on the right (`userBubble`), replies on the left (`surface`) with the coach label in the coach colour.
3. Voice note: play button, waveform, duration, transcript underneath.
4. Photos: one large (180 pt) or a row of 88 pt thumbnails, radius 14.
5. Processing card under each message: live steps from the communicator, elapsed seconds; collapses to one line when done.
6. Composer: `+` (camera, photos), text field "Dump your day…", 48 pt `load` mic on the right that turns into a send arrow when there is content.
7. Typing `/` opens the coach list (gym, nutrition) above the composer; the chosen coach shows as a pill.
8. Two-tab bar (Me, Chat), hidden while the keyboard is up.

## Copy
Interface language is English. Coach replies are dry: numbers, facts, next step. No "Great job!", no emojis.

## Me screen
1. Header: "Me" (Righteous 30), weekday and date, connection dot.
2. One sentence about today from the orchestrator, 22 pt semibold. Describes, never grades.
3. Body card (the hero): anatomical front/back figure, muscle tint in four steps through an overlay blend so fibres stay visible; `load` amber for trained in the last 24 h, the same hue dimmed for recovering. No pulsing, no rainbow. Tap a muscle for recovery % and weekly sets; flip with the toggle or a horizontal swipe. Goal focus muscles are named in the legend, not drawn on the body.
4. Goal card: the goal photo as a 76×96 thumbnail only, target weight large, progress track from the start weight, weight trend chart (daily weigh-ins as faded dots, trend as the line), ETA from the last 14 days.
5. Fuel card: protein first, then energy against the plan, then the 7-day balance as bars above/below the plan line.
6. Next: the gym and nutrition coaches' headline for the next session plus up to four lines.
7. Today: a vertical timeline of meals, workouts, weigh-ins and notes with their source.
8. Footer: which wearables are connected.
