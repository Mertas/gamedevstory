// Аудит (дыры тестов): генератор процедурных квестов (questgen.ts, PLAN-44) — без прямых тестов.
// Контракт: до первого релиза квестов нет; шаблон не повторяется дважды подряд; суммы
// масштабируются годом; эффекты вариантов меняют состояние (деньги/фанаты/статы/исследования)
// и не уводят счётчики в минус; неизвестный вариант — null.
import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/engine';
import { createRng } from '../src/core/rng';
import { buildGeneratedQuest, resolveGeneratedQuest } from '../src/core/systems/questgen';
import type { GameRecord, GameState } from '../src/core/types';

function ready(seed = 5, year = 1): GameState {
  const g = newGame(seed);
  g.history.push({} as GameRecord);
  g.year = year;
  return g;
}

describe('questgen: процедурные квесты', () => {
  it('до первого релиза — null', () => {
    const g = newGame(1);
    expect(buildGeneratedQuest(g, createRng(1))).toBeNull();
  });

  it('после релиза квест собирается, шаблон не повторяется дважды подряд', () => {
    const g = ready();
    const seen: number[] = [];
    for (let i = 0; i < 30; i++) {
      const q = buildGeneratedQuest(g, createRng(100 + i));
      expect(q).not.toBeNull();
      expect(q!.title.length).toBeGreaterThan(0);
      expect(q!.options.length).toBeGreaterThanOrEqual(2);
      seen.push(g.story!.flags.lastQuestIdx!);
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]); // подряд не повторяется
    expect(new Set(seen).size).toBeGreaterThan(3); // и не залипает на одном
  });

  it('суммы растут с годом партии (инфляция шаблона)', () => {
    const build = (year: number, idx: string) => {
      const g = ready(5, year);
      g.story!.flags.lastQuestIdx = -1;
      // ищем конкретный шаблон перебором сидов: pirates есть с 1-го релиза
      for (let s = 0; s < 80; s++) {
        const q = buildGeneratedQuest(g, createRng(s));
        if (q?.template === idx) return q;
      }
      return null;
    };
    const p1 = build(1, 'pirates');
    const p8 = build(8, 'pirates');
    expect(p1).not.toBeNull();
    expect(p8).not.toBeNull();
    expect(p8!.params.a!).toBeGreaterThan(p1!.params.a!);
    // год 1: 80 × (0.7 + 0.15) = 68; год 8: 80 × min(2.3, 0.7 + 1.2) = 152
    expect(p1!.params.a).toBe(68);
    expect(p8!.params.a).toBe(152);
  });

  it('варианты меняют состояние, фанаты не уходят в минус, неизвестный id — null', () => {
    const g = ready();
    const q = {
      template: 'interview',
      title: 'T',
      text: 'T',
      options: [{ id: 'accept', label: 'A' }],
      params: {},
    };
    g.fans = 0;
    const rng = createRng(1);
    let dropped = false;
    for (let i = 0; i < 20 && !dropped; i++) {
      const before = g.fans;
      resolveGeneratedQuest(g, q, 'accept', rng);
      expect(g.fans).toBeGreaterThanOrEqual(0);
      if (g.fans < before) dropped = true; // ветка «вырвали фразу» (фанаты −15) сработала и не пробила пол
    }
    expect(dropped).toBe(true);
    expect(resolveGeneratedQuest(g, q, 'нет-такого', createRng(1))).toBeNull();
  });

  it('спонсор «взять деньги» добавляет кассу и снимает фанатов; конференция поднимает стат', () => {
    const g = ready();
    g.staff[0]!.stats.program = 10;
    g.fans = 100;
    const m0 = g.money;
    const sponsor = { template: 'sponsor', title: 'T', text: 'T', options: [{ id: 'take', label: 'T' }], params: { c: 250 } };
    expect(resolveGeneratedQuest(g, sponsor, 'take', createRng(2))).toContain('250K');
    expect(g.money).toBe(m0 + 250);
    expect(g.fans).toBe(85);

    const conf = { template: 'conference', title: 'T', text: 'T', options: [{ id: 'all', label: 'T' }], params: { d: 100, e: 80 } };
    const s0 = g.staff.map((s) => s.stats.program + s.stats.scenario + s.stats.graphics + s.stats.sound);
    resolveGeneratedQuest(g, conf, 'all', createRng(2));
    const s1 = g.staff.map((s) => s.stats.program + s.stats.scenario + s.stats.graphics + s.stats.sound);
    expect(s1.reduce((a, b) => a + b, 0)).toBe(s0.reduce((a, b) => a + b, 0) + g.staff.length);
  });
});
