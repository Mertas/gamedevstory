// Аудит (дыры тестов): тикер сессии — самый «серверный» класс, который не был покрыт напрямую.
// Проверяем: пауза останавливает время, но не логику попапа; банкротство останавливает тик;
// ошибка в тике не роняет процесс (лог + форс-сейв); clamped скорость.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameTicker, type TickerHost } from '../src/server/ticker';
import { newGame } from '../src/core/engine';
import { resetChat } from '../src/shared/chat';
import type { GameState } from '../src/core/types';

function makeHost(game: GameState, speed = 1): TickerHost & { calls: Record<string, number> } {
  const calls = { tick: 0, emit: 0, autosave: 0, autopilot: 0, gamedex: 0, phases: 0, minigame: 0, mail: 0, chat: 0 };
  const host: TickerHost & { calls: Record<string, number> } = {
    game,
    chat: resetChat(),
    speed,
    calls,
    emitTick() { calls.emit++; },
    maybeAutopilot() { calls.autopilot++; },
    maybeGamedexTimeout() { calls.gamedex++; },
    maybeTriggerPhases() { calls.phases++; },
    maybeFillMinigame() { calls.minigame++; },
    maybeMailLetters() { calls.mail++; },
    pumpChatThread() { calls.chat++; },
    autosave() { calls.autosave++; },
  };
  return host;
}

function tickOnce(host: TickerHost, ms = 1000): void {
  vi.useFakeTimers();
  const t = new GameTicker(host);
  t.start();
  vi.advanceTimersByTime(ms);
  t.stop();
  vi.useRealTimers();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GameTicker', () => {
  it('на паузе (speed 0) время не идёт, но Gamedex-таймер и автопилот живы', () => {
    const g = newGame(1);
    const host = makeHost(g, 0);
    const week0 = g.week;
    tickOnce(host, 2000); // на паузе шаг = TICK_MS / 0.5 = 2 с
    expect(g.week).toBe(week0);
    expect(host.calls.gamedex).toBe(1);
    expect(host.calls.autopilot).toBe(0); // события нет — автопилот не нужен
    expect(host.calls.emit).toBe(0);
    expect(host.calls.autosave).toBe(0);
  });

  it('с висящим попапом: время стоит, но автопилот и мини-игра получают ход', () => {
    const g = newGame(2);
    g.pendingEvent = { type: 'info', title: 'Т', text: 'Т' };
    const host = makeHost(g, 1);
    const week0 = g.week;
    tickOnce(host);
    expect(g.week).toBe(week0);
    expect(host.calls.autopilot).toBe(1);
    expect(host.calls.minigame).toBe(1);
    expect(host.calls.gamedex).toBe(1);
    expect(host.calls.emit).toBe(0);
  });

  it('обычный день: тик идёт, сейв, фазы, письма, кадр тика', () => {
    const g = newGame(3);
    const host = makeHost(g, 1);
    const week0 = g.week;
    tickOnce(host);
    expect(g.week).toBe(week0 + 1);
    expect(host.calls.phases).toBe(1);
    expect(host.calls.mail).toBe(1);
    expect(host.calls.chat).toBe(1);
    expect(host.calls.autosave).toBe(1);
    expect(host.calls.emit).toBe(1);
  });

  it('банкротство останавливает тик (события/автопилот уже не бегут)', () => {
    const g = newGame(4);
    g.bankrupt = true;
    const host = makeHost(g, 1);
    const week0 = g.week;
    tickOnce(host);
    expect(g.week).toBe(week0);
    expect(host.calls.phases).toBe(0);
    expect(host.calls.emit).toBe(0);
  });

  it('ошибка внутри тика не роняет процесс: лог + принудительный сейв', () => {
    const g = newGame(5);
    const host = makeHost(g, 1);
    // подсовываем поломку в шаг (автопилот бросает)
    host.maybeTriggerPhases = () => { throw new Error('бум'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tickOnce(host);
    expect(spy).toHaveBeenCalled();
    expect(host.calls.autosave).toBeGreaterThanOrEqual(1);
  });

  it('скорость клампится: отрицательная/NaN ведёт себя как 0/1 без зависания', () => {
    const g = newGame(6);
    const host = makeHost(g, Number.NaN);
    const week0 = g.week;
    tickOnce(host);
    expect(g.week).toBe(week0 + 1); // NaN → 1
  });
});
