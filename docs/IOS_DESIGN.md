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

## The main item
A quiet tile that leads by size and place. The accent touches only small parts: the time, a thin mark, the working muscle. No filled slabs of accent anywhere; a filled accent is for one button.

## Moving figure
- Drawn in code (`ios/MirrorMode/Motion`): a skeleton in centimetres with constant limb lengths, inverse kinematics for hands and feet, and muscles as two edges that bend around the joints.
- Looks like the body map: neutral greys, light seams, fine fibres. Working muscles go from deep to bright accent with the effort; faint helpers stay grey.
- Each move is seen from the side that shows its technique, at a real tempo: slow with the load, short pause, faster against it.
- Up to three marks, each a few words that agree with the server's texts and are true during the whole movement. A label never covers the body or the equipment, a line never crosses the head, an arm or another line; a test checks every move.
- Under the large figure one quiet word for breathing: out on the effort, in on the way back, "Keep breathing" for holds.
- Side view for most moves, front for pressing and raising overhead or sideways, back for pulling down and pulling up.
- Standing figures stand beside the text, lying ones get their own line. A weight plate near the viewer is tinted glass: it reads as a plate and the body shows through it.
- A figure that is hidden, covered, scrolled away or in the background rests. Reduce Motion shows start and end next to each other.
- One table entry per move in `MovesLegs.swift`, `MovesPush.swift` and `MovesPull.swift`. Tests check limbs, planted feet, joint ranges, the loop and the path of the weight between the key poses. They also hold the points that matter for safety: the bar over the middle of the foot, upright forearms under a press, the bar on the chest, the knee at 90 degrees in the leg press, the chin over the bar, and a rule for every mark that must be true for the pose it stands on.

## Training
Today opens the session, the session opens an exercise. Dose first ("3 x 6 to 8"), then weight or effort, then rest. A move without a figure is shown as text. Nothing to tick off.

## Receipts instead of forms
When agents save something, the chat shows a receipt with what was understood. A wrong one is fixed by saying so ("it was two eggs, not three") or with Undo. That is the only button that changes data.

Receipts stand above the text of the answer: they arrive first, and what comes later goes below, so nothing moves under a finger.

## The conversation holds still
- After sending, the own message goes to the top of the screen once, also when the person was far up in the history. The answer grows below it. Of a tall own message only the end stays, so that the answer has room.
- An answer longer than the screen is read from its beginning. The view never follows its growth, and never pulls back somebody who scrolled.
- A message written while Mirror is answering joins the same exchange, so the running answer stays on screen.
- When there is more below, a small round button in the right margin says so. It covers no words.
- Opened without an answer in work, the conversation shows its end.

## What Mirror knows
- You shows the findings themselves ("Works best in the evening"), not a menu entry. The page behind it lists everything the plans are built on.
- What was noticed stands apart from what was said. Every finding shows its count, one mark per planned time, so three never look as certain as twenty. Days without a word are not counted, and the page says so.
- No switches and no delete buttons. A line opens the conversation about itself, with two or three short sentences to send.
- A limit, what somebody avoids and the goal never offer "Don't use this any more". They end or change when the person says how it is now.
- "Don't use this" is the honest word: the message itself stays in the conversation.
