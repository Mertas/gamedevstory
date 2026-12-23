// PLAN-58 «Живой рынок»: дрейф популярности жанров во времени (plan/09 §6).
// Популярность жанра — не константа, а медленная волна:
//   значение = база (A 1.2 / B 1.0 / C 0.85) + амплитуда 0.25 × sin(2π(год − фаза)/период)
// Градация: >1.12 — A, 0.95–1.12 — B, ниже — C (порог в CONFIG.POP_TREND_CUT_*).
// Жанры разбиты на когорты (хеш id — одинаково на сервере и клиенте), фазы когорт идут
// по кругу периода: пока одна когорта на пике, другая остывает — «жанр-лидер» меняется
// раз в 2–3 года (plan/09 §6). Функция чистая: состояние партии не нужно (год — из
// state.year), сейв не меняется (SAVE_VERSION прежний), клиент считает то же самое.
import { CONFIG } from '../core/config';

export type PopGrade = 'A' | 'B' | 'C';
export type TrendDirection = 'up' | 'down' | 'flat';

/** FNV-1a 32 бита: когорта жанра не зависит от порядка строк в БД и от платформы. */
function hashId(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Когорта жанра (0..POP_TREND_COHORTS−1) — от id, а не от индекса в списке. */
export function trendCohort(id: string): number {
  const n = Math.max(1, Math.round(CONFIG.POP_TREND_COHORTS));
  return (hashId(id) >>> 3) % n;
}

/** Сдвиг фазы когорты в годах: когорты равномерно разнесены по периоду волны. */
export function trendPhase(id: string): number {
  const n = Math.max(1, Math.round(CONFIG.POP_TREND_COHORTS));
  return (trendCohort(id) * CONFIG.POP_TREND_PERIOD) / n;
}

/** Числовое значение популярности (до округления в градацию): база ± амплитуда. */
export function popularityValue(base: string, id: string, year: number): number {
  const b = CONFIG.POP_MULT[base] ?? 1;
  const y = Number.isFinite(year) ? year : 1;
  const period = Math.max(1, CONFIG.POP_TREND_PERIOD);
  return b + CONFIG.POP_TREND_AMP * Math.sin((2 * Math.PI * (y - trendPhase(id))) / period);
}

/** Градация популярности жанра в этом году: >CUT_A — A, ≥CUT_B — B, ниже — C. */
export function popularityGrade(base: string, id: string, year: number): PopGrade {
  const v = popularityValue(base, id, year);
  if (v > CONFIG.POP_TREND_CUT_A) return 'A';
  if (v >= CONFIG.POP_TREND_CUT_B) return 'B';
  return 'C';
}

/** Куда движется популярность к следующему году: up / down / flat (стрелка в мастере). */
export function popularityTrend(base: string, id: string, year: number): TrendDirection {
  const d = popularityValue(base, id, year + 1) - popularityValue(base, id, year);
  if (d > CONFIG.POP_TREND_ARROW_EPS) return 'up';
  if (d < -CONFIG.POP_TREND_ARROW_EPS) return 'down';
  return 'flat';
}

/** Стрелка тренда для интерфейса и сводок. */
export const TREND_ARROW: Record<TrendDirection, string> = { up: '↑', down: '↓', flat: '→' };

/** Множитель продаж популярности жанра по градации (единый словарь CONFIG.POP_MULT). */
export function popMult(grade: string): number {
  return CONFIG.POP_MULT[grade] ?? 1;
}

export interface TrendEntry {
  id: string;
  base: string; // базовая градация жанра (A/B/C)
  label: string; // человеческое имя («Ролевая игра»)
}

/** Сводка рынка на год: кто в моде (топ по популярности) и кто остыл (низ списка).
 *  Общая для журнала студии (все жанры) и контекста LLM-решения (открытые жанры). */
export function trendHeadline(
  entries: readonly TrendEntry[],
  year: number,
  hotN = 3,
  coldN = 2,
): { hot: string[]; cold: string[] } {
  const rows = entries
    .map((e) => ({ e, v: popularityValue(e.base, e.id, year) }))
    .sort((a, b) => b.v - a.v || (a.e.id < b.e.id ? -1 : 1));
  // Нормализуем счётчики: slice(-0) — это slice(0), то есть «весь хвост», а не пустой
  // список. При coldN=0 прежняя формула возвращала все холодные жанры вместо нуля.
  const hotCount = Math.max(0, Math.min(Math.floor(hotN), rows.length));
  const hot = rows.slice(0, hotCount).map((r) => r.e.label);
  const rest = rows.slice(hot.length);
  const coldCount = Math.max(0, Math.min(Math.floor(coldN), rest.length));
  const cold = rest.slice(rest.length - coldCount).map((r) => r.e.label);
  return { hot, cold };
}
