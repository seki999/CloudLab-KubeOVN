import { describe, expect, it } from 'vitest';
import { BROWSER_LABS, getLab, multiCloudPreset, PRESETS } from '@cloudlab/network-simulator';
import type { Topology } from '@cloudlab/network-simulator';
import { LESSONS, REQUIRED_SECTIONS, STAGES } from './lessons';
import { OSI_LAYERS } from './osi';
import { CONSOLE_SERVICE_KEYS, SERVICES } from './services';
import { buildScenarioTopology, judgeScenario, SCENARIOS } from './troubleshooting';
import type { SimScenario } from './troubleshooting';

describe('lessons', () => {
  it('has exactly 30 lessons numbered 1..30', () => {
    expect(LESSONS.map((l) => l.id)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it.each(LESSONS.map((l) => [l.id, l] as const))('lesson %i is complete', (_id, l) => {
    expect(l.title && l.titleEn && l.titleJa, 'titles').toBeTruthy();
    expect(STAGES.some((s) => s.n === l.stage), 'stage').toBe(true);
    expect(l.minutes).toBeGreaterThan(0);
    expect(l.objectives.length).toBeGreaterThanOrEqual(2);
    expect(l.glossary.length).toBeGreaterThanOrEqual(2);
    expect(l.references.length).toBeGreaterThanOrEqual(2);
    for (const r of l.references) expect(r.url).toMatch(/^https:\/\//);
    for (const name of REQUIRED_SECTIONS) {
      const s = l.sections.find((x) => x.title === name);
      expect(s, `section ${name}`).toBeDefined();
      expect(s!.body.length, `section ${name} body`).toBeGreaterThan(30);
    }
    expect(l.quiz.length).toBeGreaterThanOrEqual(3);
    for (const q of l.quiz) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(q.options.length);
      expect(q.explain.length).toBeGreaterThan(0);
    }
    if (l.browserLab) expect(getLab(l.browserLab), `browserLab ${l.browserLab}`).toBeDefined();
    if (l.diagram) expect(PRESETS[l.diagram], `diagram ${l.diagram}`).toBeDefined();
  });

  it('every browser lab points at an existing lesson', () => {
    const ids = new Set(LESSONS.map((l) => l.id));
    for (const lab of BROWSER_LABS) expect(ids.has(lab.lesson), lab.id).toBe(true);
    expect(BROWSER_LABS.length).toBeGreaterThanOrEqual(10);
  });

  it('OSI layers reference existing lessons', () => {
    const ids = new Set(LESSONS.map((l) => l.id));
    for (const layer of OSI_LAYERS) for (const n of layer.lessons) expect(ids.has(n), `L${layer.n} → ${n}`).toBe(true);
  });
});

describe('service mapping', () => {
  it('has the 9 documented fields for every service', () => {
    for (const s of SERVICES) {
      expect(s.definition && s.providerDiff && s.localImpl, s.key).toBeTruthy();
      expect(s.useCases.length && s.gaps.length && s.steps.length && s.docs.length, s.key).toBeTruthy();
      expect(s.osi.length, s.key).toBeGreaterThan(0);
      expect(s.example.code.length, s.key).toBeGreaterThan(0);
    }
  });
  it('console service keys resolve', () => {
    for (const key of Object.values(CONSOLE_SERVICE_KEYS)) expect(SERVICES.some((s) => s.key === key), key).toBe(true);
  });
});

/** Repairs used to prove each simulated fault is solvable. Default: the healthy preset. */
const FIXES: Record<string, (t: Topology) => Topology> = {
  'mtu-mismatch': (t) => {
    t.gateways.find((g) => g.id === 'vpn-azure')!.mtu = 1500;
    return t;
  },
};

describe('troubleshooting scenarios', () => {
  it('has 30 scenarios with unique ids', () => {
    expect(SCENARIOS).toHaveLength(30);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(30);
  });

  const sims = SCENARIOS.filter((s): s is SimScenario => s.kind === 'sim');
  it.each(sims.map((s) => [s.id, s] as const))('%s fails when injected and passes when fixed', (_id, s) => {
    expect(judgeScenario(s, buildScenarioTopology(s)).pass).toBe(false);
    const fixed = (FIXES[s.id] ?? (() => multiCloudPreset()))(buildScenarioTopology(s));
    const r = judgeScenario(s, fixed);
    expect(r.pass, r.details.join('\n')).toBe(true);
  });

  it('diag scenarios have a valid answer and labelled sample output', () => {
    for (const s of SCENARIOS) {
      if (s.kind !== 'diag') continue;
      expect(s.answer).toBeLessThan(s.options.length);
      expect(s.sampleOutput).toMatch(/SAMPLE/);
    }
  });
});
