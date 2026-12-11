import { LESSONS } from './lessons';
import type { GlossaryTerm } from './lessons';

export interface GlossaryEntry extends GlossaryTerm {
  lessons: number[];
}

/** Aggregates the trilingual terms declared in every lesson, de-duplicated by English term. */
export function buildGlossary(): GlossaryEntry[] {
  const map = new Map<string, GlossaryEntry>();
  for (const l of LESSONS) {
    for (const g of l.glossary) {
      const key = g.en.toLowerCase();
      const cur = map.get(key);
      if (cur) {
        if (!cur.lessons.includes(l.id)) cur.lessons.push(l.id);
        if (!cur.desc && g.desc) cur.desc = g.desc;
      } else map.set(key, { ...g, lessons: [l.id] });
    }
  }
  return [...map.values()].sort((a, b) => a.en.localeCompare(b.en));
}
