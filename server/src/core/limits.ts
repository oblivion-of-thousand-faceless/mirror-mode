// Which parts of the body must not be loaded. The words of a limit are for people; the regions next to them are what code checks.
import { saysNothing } from "../i18n.ts";
import type { Region } from "./moves.ts";

/** `unclear` holds the words of an injury that names no part of the body: until that is known, no exercises are given at all. */
export type Limits = { regions: Map<Region, string>; unclear: string | null };

// English and Ukrainian, the second as \u escapes: knee, lower back and spine, shoulder, elbow, wrist, hip, ankle, neck.
const NAMED: [RegExp, Region[]][] = [
  [/\bknees?\b|patell|menisc|\bacl\b|\u043a\u043e\u043b\u0456\u043d/iu, ["knee"]],
  [/(?<!\b(?:come|comes|coming|came|get|getting|go|going|be|bring|put|call)\s)\bback\b(?!\s+(?:to|at|by|in|on|from|for|home|soon|later|after|until|into|squats?)\b)|\bspine\b|lumbar|sciatic|\bdiscs?\b|\u0441\u043f\u0438\u043d(?:\u0430|\u0438|\u0456|\u0443|\u043e\u044e)(?!\p{L})|\u043f\u043e\u043f\u0435\u0440\u0435[\u043a\u0447]|\u0445\u0440\u0435\u0431/iu, ["lower_back"]],
  [/\bshoulders?\b|rotator|\u043f\u043b\u0435\u0447/iu, ["shoulder"]],
  [/\belbows?\b|\u043b\u0456\u043a(?:\u043e\u0442|\u0442)/iu, ["elbow"]],
  [/\bwrists?\b|carpal|\u0437\u0430\u043f.?\u044f\u0441\u0442/iu, ["wrist"]],
  [/\bhips?\b|\bgroin\b|\u0441\u0442\u0435\u0433\u043d|\u043a\u0443\u043b\u044c\u0448|(?<!\p{L})\u0442\u0430\u0437|(?<!\p{L})\u043f\u0430\u0445(?:\u0443|\u043e\u043c)?(?!\p{L})/iu, ["hip"]],
  [/\bankles?\b|achilles|\u0449\u0438\u043a\u043e\u043b\u043e\u0442|\u0433\u043e\u043c\u0456\u043b\u043a/iu, ["ankle"]],
  [/\bneck\b|(?<!\p{L})\u0448\u0438(?:\u044f|\u0457|\u044e|\u0454\u044e)(?!\p{L})/iu, ["neck"]],
];
// Looser words count only next to pain: hand, hamstring, thigh, calf, foot, leg, arm.
const WITH_PAIN: [RegExp, Region[]][] = [
  [/\b(?:hands?|fingers?|thumbs?)\b|\u043a\u0438\u0441\u0442|\u043f\u0430\u043b(?:\u0435\u0446\u044c|\u044c\u0446)/iu, ["wrist"]],
  [/hamstrings?|\bthighs?\b|\bquads?\b|\bglutes?\b|\u0441\u0456\u0434\u043d\u0438\u0446/iu, ["hip", "knee"]],
  [/\bcal(?:f|ves)\b|\bshins?\b|\u043b\u0438\u0442\u043a|\u0456\u043a\u0440(?:\u0430|\u0438|\u0443)/iu, ["ankle", "knee"]],
  [/\bfoot\b|\bfeet\b|\btoes?\b|\bheels?\b|\u0441\u0442\u043e\u043f(?:\u0430|\u0438|\u0456|\u0443)|\u043f.?\u044f\u0442(?:\u0430|\u0438|\u0456|\u0443|\u043a)/iu, ["ankle"]],
  [/\blegs?\b|(?<!\p{L})\u043d(?:\u0456\u0433|\u043e\u0433|\u043e\u0437)/iu, ["knee", "hip", "ankle"]],
  [/\barms?\b|(?<!\p{L})\u0440\u0443\u043a|(?<!\p{L})\u0440\u0443\u0446/iu, ["shoulder", "elbow", "wrist"]],
];
// Pain, injury, surgery and the like. The same words in Ukrainian follow.
const PAIN = /\bpain|hurt|\bsore|injur|\bach(?:e|es|ing)\b|\btorn\b|strain|sprain|surger|operated|fractur|inflam|tendin|tendon|arthrit|swoll|swell|dislocat|hernia|\u0431\u0456\u043b\u044c|\u0431\u043e\u043b(?:\u0438\u0442\u044c|\u044f\u0442\u044c|\u044e|\u0456|\u0456\u0432|\u044f\u0447)|\u0442\u0440\u0430\u0432\u043c|\u0440\u043e\u0437\u0442\u044f\u0433\u043d\u0435\u043d|\u043f\u0435\u0440\u0435\u043b\u043e\u043c|\u0432\u0438\u0432\u0438\u0445|\u0437\u0430\u043f\u0430\u043b\u0435\u043d|\u043e\u043f\u0435\u0440\u0430\u0446\u0456|\u043d\u0430\u0431\u0440\u044f\u043a|\u0437\u0430\u0449\u0435\u043c|\u0433\u0440\u0438\u0436\u0430/iu;
// Pain that says nothing about joints, and ordinary sore muscles.
const OTHER_PAIN = /pain-?free|painless|muscle soreness|sore muscles|\bdoms\b|sore throat|(?:stomach|head|tooth|ear|belly|period) ?(?:pain|ache)s?|\u0431\u0456\u043b\u044c (?:\u0443|\u0432) (?:\u0433\u043e\u0440\u043b\u0456|\u0436\u0438\u0432\u043e\u0442\u0456|\u0433\u043e\u043b\u043e\u0432\u0456)|(?:\u0431\u043e\u043b\u0438\u0442\u044c|\u0431\u043e\u043b\u044f\u0442\u044c) (?:\u0433\u043e\u043b\u043e\u0432\u0430|\u0433\u043e\u0440\u043b\u043e|\u0436\u0438\u0432\u0456\u0442|\u0437\u0443\u0431)|\u043a\u0440\u0435\u043f\u0430\u0442\u0443\u0440\p{L}*/giu;

/** The regions a text names. `always` is for texts that are limits by nature; elsewhere a region counts only together with pain. */
export function readLimit(text: string, always: boolean): { regions: Region[]; unclear: boolean } {
  if (saysNothing(text)) return { regions: [], unclear: false };
  const pain = PAIN.test(text.replace(OTHER_PAIN, " "));
  const found = new Set<Region>();
  if (always || pain) for (const [word, regions] of NAMED) if (word.test(text)) regions.forEach((r) => found.add(r));
  if (pain && !found.size) for (const [word, regions] of WITH_PAIN) if (word.test(text)) regions.forEach((r) => found.add(r));
  return { regions: [...found], unclear: pain && !found.size };
}
