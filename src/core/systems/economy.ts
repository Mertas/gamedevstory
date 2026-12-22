// PLAN-57: постоянные расходы студии — аренда офиса.
// До этого у игры не было ни одной постоянной статьи расходов, кроме зарплат (и те — с 2-го года).
// Аренда растёт с офисом, числом мест и годом студии: письмо лаборатории прямо называет
// «аренду» механикой, которая должна сдерживать позднюю инфляцию (не CONFIG-стоки).
import { CONFIG } from '../config';
import { log } from '../log';
import type { GameState } from '../types';

/** Аренда офиса, K/день: тариф офиса + места сверх стартовых, всё × рост по году студии. */
export function rentPerDay(state: GameState): number {
  const base = CONFIG.RENT_BASE[state.officeLevel - 1] ?? CONFIG.RENT_BASE[0]!;
  const extraSeats = Math.max(0, (state.seats ?? CONFIG.STAFF_SEATS_BASE) - CONFIG.STAFF_SEATS_BASE);
  const yearMult = Math.pow(CONFIG.RENT_YEAR_GROWTH, Math.max(0, (state.year ?? 1) - 1));
  return (base + extraSeats * CONFIG.RENT_PER_SEAT) * yearMult;
}

/** Ежедневный тик: списать аренду. Первый год — по-прежнему бесплатный? Нет: аренда идёт с 1-го дня. */
export function tickRent(state: GameState): void {
  const rent = rentPerDay(state);
  if (rent <= 0) return;
  state.money -= rent;
  if (state.money < 0) {
    // нехватка аренды не банкротит мгновенно — сработает обычный контур (зарплаты/движок), но пишем в лог
    log(state, `Аренда офиса не оплачена (${Math.round(rent)}K/день) — касса в минусе`);
  }
}
