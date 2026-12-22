// «Одно событие за раз»: попапы-события (буст, мини-игра, Gamedex, сюжет, сага, итог партии…)
// не теряются, если сцена занята — они встают в очередь и всплывают по одному в первый свободный
// момент (аудит: раньше часть событий молча перетирала/теряла друг друга).
import type { GameState, PendingEvent } from './types';

/** Событие очереди — всегда непустое. */
export type QueuedEvent = Exclude<PendingEvent, null>;

/** Поставить событие в очередь (без показа). */
export function queueEvent(state: GameState, ev: QueuedEvent): void {
  const q = (state.eventQueue ??= []);
  q.push(ev);
}

/** Показать событие сейчас, если сцена свободна; иначе — отложить в очередь. */
export function pushEvent(state: GameState, ev: QueuedEvent): void {
  if (!state.pendingEvent) state.pendingEvent = ev;
  else queueEvent(state, ev);
}

/** Убрать из очереди события, подходящие под условие (напр. Gamedex «уехала» — пропуск). */
export function dropQueuedEvents(state: GameState, pred: (ev: QueuedEvent) => boolean): void {
  if (!state.eventQueue?.length) return;
  state.eventQueue = state.eventQueue.filter((ev) => !pred(ev));
}

/** Сцена освободилась — показать первое отложенное событие (одно за раз). */
export function flushEventQueue(state: GameState): void {
  if (state.pendingEvent || !state.eventQueue?.length) return;
  state.pendingEvent = state.eventQueue.shift() ?? null;
}
