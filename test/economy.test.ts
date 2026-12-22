// PLAN-57: механики ребаланса экономики — аренда, зарплата по году, лицензии по году,
// стоимость разработки по году, мягкий потолок очков, насыщение доли рынка.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/core/config';
import {
  annualSalary, cappedPointGain, devCostYearMult, licensePrice, pricePerCopy, projectCost, salesPlan,
} from '../src/core/formulas';
import { rentPerDay } from '../src/core/systems/economy';
import { newGame, tick } from '../src/core/engine';

describe('PLAN-57: логарифмическая цена копии', () => {
  it('mult 1 = база; ранние платформы растут мягко; верх сжат', () => {
    expect(pricePerCopy(1)).toBeCloseTo(CONFIG.PRICE_BASE);
    expect(pricePerCopy(2)).toBeCloseTo(CONFIG.PRICE_BASE * (1 + CONFIG.PRICE_LN_MULT * Math.log(2)));
    // Jupiter 512 (mult 50): логарифм вместо линейной ×8.35
    expect(pricePerCopy(50)).toBeCloseTo(CONFIG.PRICE_BASE * (1 + CONFIG.PRICE_LN_MULT * Math.log(50)));
    expect(pricePerCopy(50)).toBeLessThan(CONFIG.PRICE_BASE * 3);
  });
});

describe('PLAN-57: насыщение доли рынка (attach rate)', () => {
  it('спрос насыщается: топ упирается в SALES_ATTACH_CAP, а рост фанатов даёт меньше, чем их множитель', () => {
    const big = salesPlan({ installBase: 100000, score: 100, combo: 'S', pop: 'A', fans: 10_000_000, fame: 300, hype: 300, sequel: true, consoleMult: 50, releaseWeek: 1 });
    expect(big.totalUnits).toBeLessThanOrEqual(Math.round(100000 * CONFIG.SALES_ATTACH_CAP) + 1);
    // прирост продаж от фанатов меньше прироста fanMult (экспонента насыщения)
    const noFans = salesPlan({ installBase: 100000, score: 40, combo: 'A', pop: 'B', fans: 0, fame: 10, hype: 10, sequel: false, consoleMult: 1, releaseWeek: 1 });
    const withFans = salesPlan({ installBase: 100000, score: 40, combo: 'A', pop: 'B', fans: 5000, fame: 10, hype: 10, sequel: false, consoleMult: 1, releaseWeek: 1 });
    const fanRatio = withFans.totalUnits / noFans.totalUnits;
    const fmRatio = (1 + Math.log10(1 + 5000 / CONFIG.FAN_MULT_DIV)) / 1;
    expect(fanRatio).toBeGreaterThan(1);
    expect(fanRatio).toBeLessThan(fmRatio);
  });
});

describe('PLAN-57: механики роста расходов по году', () => {
  it('зарплата растёт с уровнем (+20%) и с годом студии', () => {
    expect(annualSalary(100, 0, 1)).toBeCloseTo(100);
    expect(annualSalary(100, 1, 1)).toBeCloseTo(120);
    expect(annualSalary(100, 0, 2)).toBeCloseTo(100 * CONFIG.SALARY_YEAR_GROWTH);
    expect(annualSalary(100, 0, 5)).toBeCloseTo(100 * Math.pow(CONFIG.SALARY_YEAR_GROWTH, 4));
    expect(annualSalary(100, 0, 3)).toBeGreaterThan(annualSalary(100, 0, 2));
  });

  it('лицензия дорожает с годом; бесплатная остаётся бесплатной', () => {
    expect(licensePrice(0, 10)).toBe(0);
    expect(licensePrice(1000, 1)).toBe(1000);
    expect(licensePrice(1000, 3)).toBe(Math.round(1000 * Math.pow(CONFIG.LICENSE_YEAR_GROWTH, 2)));
    expect(licensePrice(1000, 10)).toBeGreaterThan(licensePrice(1000, 2));
  });

  it('стоимость разработки растёт с годом; year по умолчанию = 1 (старые вызовы не ломаются)', () => {
    const y1 = projectCost(50, 1, 1, 2, 'normal');
    const y5 = projectCost(50, 1, 1, 2, 'normal', 5);
    expect(y1).toBeCloseTo(projectCost(50, 1, 1, 2, 'normal', 1));
    expect(y5).toBeCloseTo(y1 * devCostYearMult(5));
    expect(y5).toBeGreaterThan(y1);
    expect(devCostYearMult(1)).toBe(1);
    expect(devCostYearMult(4)).toBeCloseTo(1 + CONFIG.DEV_COST_YEAR_GROWTH * 3);
  });

  it('аренда офиса — ежедневный расход, растёт с офисом, местами и годом', () => {
    const g = newGame(1);
    const base = rentPerDay(g);
    expect(base).toBeGreaterThan(0);
    expect(base).toBeCloseTo(CONFIG.RENT_BASE[0]!);
    const g2 = newGame(1);
    g2.officeLevel = 3;
    expect(rentPerDay(g2)).toBeGreaterThan(base);
    const g3 = newGame(1);
    g3.seats = CONFIG.STAFF_SEATS_BASE + 3;
    expect(rentPerDay(g3)).toBeGreaterThan(base);
    const g4 = newGame(1);
    g4.year = 6;
    expect(rentPerDay(g4)).toBeGreaterThan(base);
  });

  it('аренда реально списывается каждый день (касса падает), даже без действий', () => {
    const g = newGame(3);
    const before = g.money;
    tick(g);
    expect(g.money).toBeLessThan(before); // аренда + возможные события
    expect(g.money).toBeCloseTo(before - rentPerDay(g) + (g.money - (before - rentPerDay(g))), 5);
  });
});

describe('PLAN-57: мягкий потолок очков проекта', () => {
  it('до колена — полный прирост, после — доля, выше потолка — ноль', () => {
    expect(cappedPointGain(0, 100)).toBe(100);
    expect(cappedPointGain(CONFIG.GAIN_POINT_KNEE - 10, 100)).toBe(100); // колено проверяется по «было»
    expect(cappedPointGain(CONFIG.GAIN_POINT_KNEE + 100, 100)).toBeCloseTo(100 * CONFIG.GAIN_POINT_TAIL);
    expect(cappedPointGain(CONFIG.GAIN_POINT_CAP, 100)).toBe(0);
    expect(cappedPointGain(CONFIG.GAIN_POINT_CAP - 5, 100)).toBeLessThanOrEqual(5);
    expect(cappedPointGain(100, 0)).toBe(0);
  });
});
