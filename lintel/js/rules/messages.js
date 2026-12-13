// Checks a landlord's message for questions about protected traits before it is sent.
import { MESSAGE_RULES, toJsRegex } from './fairHousingRules.js';

const RULES = MESSAGE_RULES.map((r) => ({ ...r, re: toJsRegex(r.phrase) }));

export function checkMessageText(text) {
  if (!text) return [];
  const found = [];
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m && !found.some((f) => f.trait === r.trait)) found.push({ phrase: m[0], trait: r.trait, why: r.why });
  }
  return found;
}
