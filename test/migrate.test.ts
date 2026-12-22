// аудит-51 01-P2-7: repair консолей — старый сейв доводится до полного списка CONSOLES.
import { describe, expect, it } from 'vitest';
import { isValidGameState, migrateSave, SAVE_VERSION } from '../src/core/migrate';
import { CONSOLES } from '../src/core/data/db';
import { newGame } from '../src/core/engine';

describe('migrate: repair консолей (аудит-51 01-P2-7)', () => {
  it('пропавшая консоль добавляется по данным, существующие записи не трогаются', () => {
    const g = newGame(7);
    const keep = CONSOLES[0]!;
    const victim = CONSOLES[Math.min(3, CONSOLES.length - 1)]!;
    g.consoles[keep.id]!.base = 12345; // у «старой» записи свои значения
    delete g.consoles[victim.id]; // консоль появилась в данных позже старта партии

    const out = migrateSave(g);

    expect(out.consoles[victim.id]).toBeDefined();
    expect(out.consoles[victim.id]!.base).toBe(victim.installBase);
    expect(out.consoles[victim.id]!.licensed).toBe(victim.licenseCost === 0);
    expect(out.consoles[victim.id]!.availableAtWeek).toBeNull();
    expect(out.consoles[victim.id]!.removedAtWeek).toBeNull();
    // уже имеющаяся запись не перезаписана
    expect(out.consoles[keep.id]!.base).toBe(12345);
  });

  it('идемпотентность: повторный прогон не меняет сейв', () => {
    const g = newGame(7);
    const once = migrateSave(g);
    const snapshot = JSON.stringify(once.consoles);
    const twice = migrateSave(once);
    expect(JSON.stringify(twice.consoles)).toBe(snapshot);
  });
});

// Аудит (дыры тестов): цепочка миграций v1 → SAVE_VERSION. Раньше проверялся только repair
// консолей; здесь — старый «сырой» сейв без новых полей доводится до текущей версии, ничего
// не теряя по дороге; сейв из будущего не проходит isValidGameState.
describe('migrate: цепочка v1 → текущая версия', () => {
  it('легаси-сейв без новых полей получает все поля и не теряет данные', () => {
    const g = newGame(11);
    g.studioName = 'Старая студия';
    g.saveVersion = 1;
    // вычищаем поля, появившиеся после v1 (как в настоящем старом сейве)
    const raw = g as unknown as Record<string, unknown>;
    for (const k of [
      'gamedexHere', 'lastGamedex', 'gamedexFame', 'mail', 'mailId', 'story', 'careerManuals',
      'saga', 'franchises', 'cards', 'tv', 'combos', 'eventQueue', 'finale', 'anniversary20',
    ]) {
      delete raw[k];
    }
    for (const s of g.staff) {
      const st = s as unknown as Record<string, unknown>;
      for (const k of ['caps', 'history', 'trainCount', 'restDays']) delete st[k];
    }
    const week = g.week;
    const staffBefore = g.staff.length;

    const out = migrateSave(g);

    expect(out.saveVersion).toBe(24);
    expect(out.studioName).toBe('Старая студия');
    expect(out.week).toBe(week);
    expect(out.staff.length).toBe(staffBefore);
    expect(Array.isArray(out.mail)).toBe(true);
    expect(out.gamedexHere).toBe(false);
    expect(out.careerManuals).toBe(0);
    expect(out.story?.flags.nextQuestWeek).toBe(week + 60); // v12: слот квестов не сразу
    expect(out.franchises).toBeDefined();
    expect(out.cards).toEqual({ lastWeek: -9999, last: null });
    expect(out.tv?.nextOfferWeek).toBe(week + 30);
    expect(out.combos).toEqual({});
    expect(out.eventQueue).toEqual([]);
    expect(out.seats).toBeGreaterThanOrEqual(staffBefore);
    for (const s of out.staff) {
      expect(s.caps).toBeDefined();
      expect(Array.isArray(s.history)).toBe(true);
      expect(s.restDays).toBe(0);
      expect(s.bossId).toBeNull();
    }
    // миграция идемпотентна: второй прогон ничего не меняет
    expect(JSON.stringify(migrateSave(structuredClone(out)))).toBe(JSON.stringify(out));
  });

  it('сейв из будущего и мусор отклоняются isValidGameState', () => {
    const g = newGame(12);
    expect(isValidGameState(g)).toBe(true);
    expect(isValidGameState({ ...g, saveVersion: SAVE_VERSION + 1 })).toBe(false);
    expect(isValidGameState({ ...g, fans: -1 })).toBe(false);
    expect(isValidGameState({ ...g, week: Number.NaN })).toBe(false);
    expect(isValidGameState(null)).toBe(false);
    expect(isValidGameState({ ...g, staff: 'нет' })).toBe(false);
  });
});
