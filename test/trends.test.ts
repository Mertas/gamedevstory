// PLAN-58 «Живой рынок»: дрейф популярности жанров (plan/09 §6) + награда ×1.25 к остатку продаж.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/core/config';
import { GENRES } from '../src/core/data/db';
import { newGame, releaseAction, tick } from '../src/core/engine';
import { awardsCeremony } from '../src/core/systems/market';
import { createRng } from '../src/core/rng';
import {
  popMult, popularityGrade, popularityTrend, popularityValue, TREND_ARROW, trendCohort, trendHeadline, trendPhase,
} from '../src/shared/trends';
import type { GameRecord, GameState } from '../src/core/types';

const genre = (id: string) => GENRES.find((g) => g.id === id)!;

describe('PLAN-58: формула тренда (shared/trends)', () => {
  it('значение = база ± амплитуда; база — единый словарь CONFIG.POP_MULT', () => {
    const g = genre('puzzle'); // B (1.0)
    for (let y = 1; y <= 21; y++) {
      const v = popularityValue(g.popularity, g.id, y);
      expect(v).toBeGreaterThanOrEqual(CONFIG.POP_MULT[g.popularity]! - CONFIG.POP_TREND_AMP - 1e-9);
      expect(v).toBeLessThanOrEqual(CONFIG.POP_MULT[g.popularity]! + CONFIG.POP_TREND_AMP + 1e-9);
    }
    expect(popMult('A')).toBe(CONFIG.POP_MULT.A);
    expect(popMult('B')).toBe(CONFIG.POP_MULT.B);
    expect(popMult('C')).toBe(CONFIG.POP_MULT.C);
    expect(popMult('нет такой')).toBe(1);
  });

  it('чистая функция года и id: детерминизм и периодичность', () => {
    const g = genre('action');
    expect(popularityValue(g.popularity, g.id, 4)).toBe(popularityValue(g.popularity, g.id, 4));
    expect(popularityGrade(g.popularity, g.id, 4)).toBe(popularityGrade(g.popularity, g.id, 4));
    // период 7 лет: значение повторяется через POP_TREND_PERIOD
    expect(popularityValue(g.popularity, g.id, 4)).toBeCloseTo(popularityValue(g.popularity, g.id, 4 + CONFIG.POP_TREND_PERIOD), 9);
    // а год 1 — не «нулевая база»: тренд уже идёт
    expect(popularityValue(g.popularity, g.id, 1)).not.toBe(CONFIG.POP_MULT[g.popularity]);
  });

  it('градации: >1.12 — A, 0.95–1.12 — B, ниже — C (по порогам CONFIG)', () => {
    // action (база B): год 3 — A, год 1 — C
    expect(popularityGrade('B', 'action', 3)).toBe('A');
    expect(popularityGrade('B', 'action', 1)).toBe('C');
    // simulation (база A): год 1 — A, год 5 — B
    expect(popularityGrade('A', 'simulation', 1)).toBe('A');
    expect(popularityGrade('A', 'simulation', 5)).toBe('B');
    // educational (база C): год 1 — B (медленный подъём выше 0.95)
    expect(popularityGrade('C', 'educational', 1)).toBe('B');
    // каждая градация соответствует порогам значения
    for (const g of GENRES) {
      for (let y = 1; y <= 21; y++) {
        const v = popularityValue(g.popularity, g.id, y);
        const gr = popularityGrade(g.popularity, g.id, y);
        if (v > CONFIG.POP_TREND_CUT_A) expect(gr).toBe('A');
        else if (v >= CONFIG.POP_TREND_CUT_B) expect(gr).toBe('B');
        else expect(gr).toBe('C');
      }
    }
  });

  it('тренд-стрелка: знак шага значения на следующий год', () => {
    expect(popularityTrend('B', 'action', 1)).toBe('up'); // 0.767 → 0.926
    expect(TREND_ARROW[popularityTrend('B', 'action', 1)]).toBe('↑');
    // на пике волны — вниз или полка (не «вверх»)
    expect(popularityTrend('A', 'simulation', 2)).toBe('down');
    expect(TREND_ARROW[popularityTrend('A', 'simulation', 2)]).toBe('↓');
    for (const g of GENRES) {
      for (let y = 1; y <= 21; y++) {
        const d = popularityValue(g.popularity, g.id, y + 1) - popularityValue(g.popularity, g.id, y);
        const t = popularityTrend(g.popularity, g.id, y);
        expect(t).toBe(d > CONFIG.POP_TREND_ARROW_EPS ? 'up' : d < -CONFIG.POP_TREND_ARROW_EPS ? 'down' : 'flat');
      }
    }
  });

  it('когорты: id → фаза; фазы разнесены по кругу периода', () => {
    for (const g of GENRES) {
      const c = trendCohort(g.id);
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThan(CONFIG.POP_TREND_COHORTS);
      expect(trendPhase(g.id)).toBeCloseTo((c * CONFIG.POP_TREND_PERIOD) / CONFIG.POP_TREND_COHORTS, 9);
    }
    // в каждой когорте есть жанры (когорты не пустые)
    const used = new Set(GENRES.map((g) => trendCohort(g.id)));
    expect(used.size).toBe(CONFIG.POP_TREND_COHORTS);
  });

  it('plan/09 §6: лидер популярности меняется раз в 2–3 года, а не каждый год', () => {
    const leaders: string[] = [];
    for (let y = 1; y <= 21; y++) {
      const rows = GENRES
        .map((g) => ({ id: g.id, v: popularityValue(g.popularity, g.id, y) }))
        .sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1));
      leaders.push(rows[0]!.id);
    }
    const tenures: number[] = [];
    let cur = 1;
    for (let i = 1; i < leaders.length; i++) {
      if (leaders[i] !== leaders[i - 1]) { tenures.push(cur); cur = 1; } else cur++;
    }
    tenures.push(cur);
    const avg = tenures.reduce((a, b) => a + b, 0) / tenures.length;
    expect(avg).toBeGreaterThanOrEqual(2);
    expect(avg).toBeLessThanOrEqual(3);
    expect(new Set(leaders).size).toBeGreaterThanOrEqual(3); // лидеры действительно сменяются
  });

  it('дрейф затрагивает каждый жанр: за 21 год у всех градация меняется', () => {
    for (const g of GENRES) {
      let changes = 0;
      for (let y = 2; y <= 21; y++) {
        if (popularityGrade(g.popularity, g.id, y) !== popularityGrade(g.popularity, g.id, y - 1)) changes++;
      }
      expect(changes, g.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('trendHeadline: горячие сверху, холодные снизу, без пересечений', () => {
    const entries = GENRES.map((g) => ({ id: g.id, base: g.popularity, label: g.ru ?? g.name }));
    const h = trendHeadline(entries, 1, 3, 2);
    expect(h.hot).toHaveLength(3);
    expect(h.cold).toHaveLength(2);
    const all = new Set([...h.hot, ...h.cold]);
    expect(all.size).toBe(5);
    expect(h.hot).toEqual(['Экшен-RPG', 'Сим-RPG', 'Симулятор']); // год 1: когорта 0 на пике
    // нулевой лимит — пустой список, а не «весь хвост» (slice(-0) === slice(0))
    const zero = trendHeadline(entries, 1, 3, 0);
    expect(zero.hot).toHaveLength(3);
    expect(zero.cold).toEqual([]);
    const noHot = trendHeadline(entries, 1, 0, 2);
    expect(noHot.hot).toEqual([]);
    expect(noHot.cold).toHaveLength(2);
  });
});

// ─── механика: продажи, журнал, награды ───
function withReleased(score = 92, graphics = 200, sound = 200): { g: GameState; live: NonNullable<GameState['released']>[number]; rec: GameRecord } {
  const g = newGame(5);
  g.year = 2;
  const relWeek = CONFIG.YEAR_LENGTH + 10; // в окне церемонии
  g.week = relWeek + 3;
  const rec: GameRecord = {
    name: 'Лауреат', genreId: 'puzzle', typeId: 'reversi', consoleId: 'pc-game',
    score, units: 100, revenue: 1000, releaseWeek: relWeek, year: 2,
    attrs: { fun: 10, creativity: 10, graphics, sound }, bugs: 0, awards: [],
  };
  g.history = [rec];
  const live = {
    consoleId: 'pc-game', genreId: 'puzzle', typeId: 'reversi', mode: 'normal' as const, comboGrade: 'S' as const,
    direction: {} as never, points: { fun: 0, creativity: 0, graphics: 0, sound: 0 }, totalCost: 100, progress: 1, bugs: 0,
    weekStarted: relWeek - 1, phase: 'released' as const, proposalStaffId: null, assignments: {}, contribTotal: {},
    boostOffered: false, boostUsed: false, fame: 10, hype: 10, name: 'Лауреат', score, judgeScores: [], reviewMessages: [],
    releaseWeek: relWeek, sales: [], totalUnits: 100, totalRevenue: 1000, ended: false,
  };
  g.released = [live as never];
  return { g, live: live as never, rec };
}

describe('PLAN-58: релиз использует популярность ЭТОГО года (не константу)', () => {
  /** Одинаковая готовая игра (жанр «настолка», база B) в разные годы студии. */
  function releasedAt(year: number): { units: number; genreId: string } {
    const g = newGame(5);
    tick(g);
    g.year = year;
    g.activeGame = {
      consoleId: 'pc-game', genreId: 'table', typeId: 'pirate', mode: 'normal', comboGrade: 'B',
      direction: { cute: 0, realism: 0, approach: 5, niche: 0, simple: 0, innovation: 0, world: 0, polish: 5 },
      points: { fun: 300, creativity: 200, graphics: 150, sound: 150 },
      totalCost: 300, progress: 1, bugs: 0, weekStarted: 1, phase: 'debug',
      proposalStaffId: g.staff[1]!.id,
      assignments: { proposal: [g.staff[1]!.id], program: [g.staff[0]!.id], graphics: [], sound: [], debug: [] },
      contribTotal: {}, boostOffered: true, boostUsed: false, fame: 10, hype: 10,
      name: 'Игра года', score: null, judgeScores: [], reviewMessages: [], releaseWeek: null,
      sales: [], totalUnits: 0, totalRevenue: 0, ended: false,
    } as never;
    expect(releaseAction(g).ok).toBe(true);
    return { units: g.history[g.history.length - 1]!.units, genreId: 'table' };
  }

  it('«настолка» (база B): год 1 — спрос B, год 6 — спрос A → продаж больше', () => {
    expect(popularityGrade('B', 'table', 1)).toBe('B');
    expect(popularityGrade('B', 'table', 6)).toBe('A');
    const y1 = releasedAt(1);
    const y6 = releasedAt(6);
    // та же игра, тот же сид: в год 6 жанр в моде — продаж больше (множитель спроса 1.2 против 1.0,
    // с учётом насыщения доли рынка — прирост заметный, но меньше «в лоб» ×1.2)
    expect(y6.units).toBeGreaterThan(y1.units);
    const ratio = y6.units / y1.units;
    expect(ratio).toBeGreaterThan(1.1);
    expect(ratio).toBeLessThan(1.2);
  });

  it('action (база B): год 1 — C, год 3 — A → множитель спроса растёт с трендом', () => {
    expect(popularityGrade('B', 'action', 1)).toBe('C');
    expect(popularityGrade('B', 'action', 3)).toBe('A');
    expect(popMult(popularityGrade('B', 'action', 3))).toBeGreaterThan(popMult(popularityGrade('B', 'action', 1)));
  });
});

describe('PLAN-58: награда ×1.25 к остатку продаж (plan/05 §3.1, plan/09 §5)', () => {
  it('лауреат на продаже получает множитель ×AWARD_SALES_MULT один раз за церемонию', () => {
    const { g, live } = withReleased(95, 250, 250); // лучшая игра: и Гран-при/второе, и дизайн, и музыка
    awardsCeremony(g, createRng(7));
    // награды есть (дизайн+музыка — всегда; гран-при/второе — по шансу)
    expect(g.history[0]!.awards.length).toBeGreaterThan(0);
    // множитель применён ровно один раз, сколько бы наград ни было
    expect(live.mediaMult).toBeCloseTo(CONFIG.AWARD_SALES_MULT, 9);
    expect(CONFIG.AWARD_SALES_MULT).toBe(1.25);
  });

  it('игра, снятая с продаж, множитель не получает (продаж больше нет)', () => {
    const { g, live } = withReleased(95, 250, 250);
    live.ended = true;
    awardsCeremony(g, createRng(7));
    expect(g.history[0]!.awards.length).toBeGreaterThan(0);
    expect(live.mediaMult ?? 1).toBe(1);
  });

  it('антипремия «Худшая игра» награду-множитель не даёт', () => {
    const g = newGame(5);
    g.year = 2;
    const relWeek = CONFIG.YEAR_LENGTH + 10;
    g.history = [{
      name: 'Грязнуля', genreId: 'puzzle', typeId: 'reversi', consoleId: 'pc-game',
      score: 20, units: 10, revenue: 100, releaseWeek: relWeek, year: 2,
      attrs: { fun: 10, creativity: 10, graphics: 10, sound: 10 }, bugs: 55, awards: [],
    }];
    const live = {
      consoleId: 'pc-game', genreId: 'puzzle', typeId: 'reversi', mode: 'normal' as const, comboGrade: 'C' as const,
      direction: {} as never, points: { fun: 0, creativity: 0, graphics: 0, sound: 0 }, totalCost: 100, progress: 1, bugs: 55,
      weekStarted: relWeek - 1, phase: 'released' as const, proposalStaffId: null, assignments: {}, contribTotal: {},
      boostOffered: false, boostUsed: false, fame: 10, hype: 10, name: 'Грязнуля', score: 20, judgeScores: [], reviewMessages: [],
      releaseWeek: relWeek, sales: [], totalUnits: 10, totalRevenue: 100, ended: false,
    };
    g.released = [live as never];
    awardsCeremony(g, createRng(7));
    expect(g.awards.worst).toBe(1);
    expect((live as { mediaMult?: number }).mediaMult ?? 1).toBe(1);
  });
});

describe('PLAN-58: журнал встречает новый год строкой о моде', () => {
  it('при смене года появляется «Тренды рынка» с горячими жанрами', () => {
    const g = newGame(1);
    g.pendingEvent = null;
    // до конца года: неделя YEAR_LENGTH → на следующем тике год станет 2
    g.week = CONFIG.YEAR_LENGTH;
    tick(g);
    expect(g.year).toBe(2);
    const line = g.log.find((l) => l.text.includes('Тренды рынка, год 2'));
    expect(line).toBeTruthy();
    expect(line!.text).toContain('в моде');
    expect(line!.text).toContain('остыли');
  });
});
