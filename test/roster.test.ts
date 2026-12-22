// Аудит (дыры тестов): панель «Разговоры» — GET /api/roster (SER-27/30).
// Контракт: игрок не видит себя в списке; у соседей есть статус (typing/online/away/offline),
// счётчик непрочитанных DM и последняя игра из активного сохранения; без входа — 401.
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import express from 'express';
import { registerApi } from '../src/server/api';
import { SessionRegistry } from '../src/server/sessions';
import { UserService } from '../src/server/users';

const dirs: string[] = [];
function tmpDb(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gds-roster-'));
  dirs.push(d);
  return path.join(d, 'users.db');
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

type RosterRow = { userId: number; login: string; studio: string; status: string; unread: number; lastGame: { name: string; score: number; units: number } | null };

async function loginCookie(base: string, login: string): Promise<string> {
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login, password: '12345678' }),
  });
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

describe('GET /api/roster — панель «Разговоры»', () => {
  it('себя не показывает; статус, непрочитанные и последняя игра — по соседям', async () => {
    const users = new UserService(tmpDb());
    const registry = new SessionRegistry(users);
    const app = express();
    app.use(express.json());
    registerApi(app, { users, mail: { send: async () => 'dev' as const }, sessions: registry });
    const srv = app.listen(0);
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    try {
      users.register('Anna', '12345678');
      users.register('Boris', '12345678');
      users.register('Vera', '12345678');
      const anna = users.login('Anna', '12345678');
      const boris = users.login('Boris', '12345678');
      const vera = users.login('Vera', '12345678');
      expect(anna.ok && boris.ok && vera.ok).toBe(true);
      const annaId = users.userByToken(anna.ok ? anna.token : '')!.id;
      const borisId = users.userByToken(boris.ok ? boris.token : '')!.id;
      const veraId = users.userByToken(vera.ok ? vera.token : '')!.id;

      // без входа — отказ
      expect((await fetch(`${base}/api/roster`)).status).toBe(401);

      // у Бориса — сохранение с игрой (последняя игра в ростере)
      const payload = JSON.stringify({ game: { history: [{ name: 'Комета', score: 88.6, units: 12.34 }], staff: [], history_: [] } });
      users.createSave(borisId, 'Студия Бориса', payload, 10, 1, 100, 'normal');

      // Анна пишет Борису и Вере; от Веры ждём непрочитанное у Бориса
      users.dmSend(annaId, borisId, 'привет');
      users.dmSend(veraId, borisId, 'есть минутка?');

      // живая сессия: у Веры «печатает», у Бориса просто «онлайн» (недавно активен)
      const nowMs = Date.now();
      const live: Record<number, { lastTypingAt: number }> = {
        [veraId]: { lastTypingAt: nowMs }, // Вера печатает прямо сейчас
        [borisId]: { lastTypingAt: nowMs - 60_000 }, // Борис просто в игре (онлайн)
      };
      registry.server = ((id: number) => live[id] ?? null) as SessionRegistry['server'];

      const cookie = await loginCookie(base, 'Anna');
      const r = await fetch(`${base}/api/roster`, { headers: { cookie } });
      expect(r.status).toBe(200);
      const body = (await r.json()) as { ok: boolean; me: number; rows: RosterRow[] };
      expect(body.ok).toBe(true);
      expect(body.me).toBe(annaId);
      const logins = body.rows.map((x) => x.login).sort();
      expect(logins).toEqual(['Boris', 'Vera']); // себя (Anna) в списке нет
      const b = body.rows.find((x) => x.login === 'Boris')!;
      const v = body.rows.find((x) => x.login === 'Vera')!;
      expect(b.status).toBe('online');
      expect(v.status).toBe('typing');
      expect(b.unread).toBe(0); // Анна писала Борису сама, ей его сообщения не «непрочитаны»
      expect(b.studio).toBe('Студия Бориса');
      expect(b.lastGame).toEqual({ name: 'Комета', score: 89, units: 12.3 });

      // у Бориса — непрочитанное от Анны и Веры
      const bcookie = await loginCookie(base, 'Boris');
      const br = (await (await fetch(`${base}/api/roster`, { headers: { cookie: bcookie } })).json()) as { rows: RosterRow[] };
      expect(br.rows.find((x) => x.login === 'Anna')!.unread).toBe(1);
      expect(br.rows.find((x) => x.login === 'Vera')!.unread).toBe(1);
    } finally {
      registry.disposeAll();
      srv.close();
      users.close();
    }
  });
});
