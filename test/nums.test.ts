// Аудит (дыры тестов): человеческие числа (SER-26) — разделители разрядов и K-формат.
// Раньше модуль проверялся только косвенно через UI-контракт; фиксируем контракт явно.
import { describe, expect, it } from 'vitest';
import { fmtInt, fmtK, fmtK1 } from '../src/shared/nums';

const grp = (n: number): string => (n).toLocaleString('ru-RU'); // эталон — тот же форматтер, что и в модуле

describe('shared/nums: русские разделители и K', () => {
  it('fmtInt: разряды по три с пробелом ru-RU, дробное округляется', () => {
    expect(fmtInt(0)).toBe('0');
    expect(fmtInt(999)).toBe('999');
    expect(fmtInt(1000)).toBe(grp(1000));
    expect(fmtInt(1234567)).toBe(grp(1234567));
    expect(fmtInt(1234.6)).toBe(grp(1235));
    expect(fmtInt(-1500)).toBe(grp(-1500));
  });

  it('fmtK: тысячи с K, пробелы внутри', () => {
    expect(fmtK(0)).toBe('0K');
    expect(fmtK(500)).toBe('500K');
    expect(fmtK(5047)).toBe(`${grp(5047)}K`);
    expect(fmtK(1234567)).toBe(`${grp(1234567)}K`);
    expect(fmtK(12.4)).toBe('12K');
  });

  it('fmtK1: одна десятая только когда дробная часть есть', () => {
    expect(fmtK1(122)).toBe('122K');
    expect(fmtK1(121.94)).toBe('121,9K');
    expect(fmtK1(121.96)).toBe('122K'); // округление до 122.0 → целое
    expect(fmtK1(1234.5)).toBe(`${(1234.5).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}K`);
    expect(fmtK1(0)).toBe('0K');
  });
});
