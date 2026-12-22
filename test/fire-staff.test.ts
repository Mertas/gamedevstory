// аудит-51 01-P2-10: нельзя остаться без сотрудников (легаси-партия без ГГ).
import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/engine';
import { fireStaff } from '../src/core/systems/staff';
import { takeContract } from '../src/core/systems/progression';
import { createRng } from '../src/core/rng';
import type { ActiveGame } from '../src/core/types';

describe('fireStaff: защита от пустой студии (аудит-51 01-P2-10)', () => {
  it('последнего сотрудника уволить нельзя; при двух — можно, дальше снова нет', () => {
    const g = newGame(7);
    const lone = g.staff[0]!;
    lone.hero = false; // легаси-партия без ГГ и партнёра
    delete lone.partnerPct;
    g.staff = [lone];
    expect(fireStaff(g, lone.id).ok).toBe(false);
    expect(g.staff.length).toBe(1);

    const copy = { ...lone, id: `${lone.id}-x` };
    g.staff.push(copy);
    expect(fireStaff(g, copy.id).ok).toBe(true);
    expect(fireStaff(g, lone.id).ok).toBe(false); // снова последний
    expect(g.staff.length).toBe(1);
  });
});

// аудит: уволенный не остаётся «призраком» в контрактах и в текущем проекте
describe('fireStaff: чистит контракты и назначения проекта', () => {
  it('убирает уволенного из бригад контрактов, ролей и сценариста', () => {
    const g = newGame(11);
    g.money = 5000;
    const a = g.staff[0]!;
    const b = g.staff[1]!;
    b.hero = false;
    delete b.partnerPct;
    expect(takeContract(g, 1, [b.id], createRng(1)).ok).toBe(true);
    g.activeGame = {
      consoleId: 'pc-game', genreId: 'table', typeId: 'pirate', mode: 'normal',
      comboGrade: 'C', direction: { cute: 0, realism: 0, approach: 0, niche: 0, simple: 0, innovation: 0, world: 0, polish: 0 },
      points: { fun: 0, creativity: 0, graphics: 0, sound: 0 }, totalCost: 100, progress: 0, bugs: 0,
      weekStarted: 1, phase: 'dev', proposalStaffId: b.id,
      assignments: { proposal: [b.id], program: [a.id], graphics: [], sound: [], debug: [] },
      contribTotal: {}, boostOffered: false, boostUsed: false, fame: 10, hype: 10,
      name: '', score: null, judgeScores: [], reviewMessages: [], releaseWeek: null,
      sales: [], totalUnits: 0, totalRevenue: 0, ended: false,
    } as ActiveGame;
    expect(fireStaff(g, b.id).ok).toBe(true);
    expect(g.contracts[0]!.staffIds).not.toContain(b.id);
    const ag = g.activeGame!;
    expect(ag.assignments.proposal ?? []).not.toContain(b.id);
    expect(ag.proposalStaffId).toBeNull();
  });
});
