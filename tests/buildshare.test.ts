import { describe, expect, it } from 'vitest';
import { presetTeam } from '../src/engine/presets';
import { decodeBuildCode, encodeBuildCode } from '../src/engine/buildShare';
import type { Build } from '../src/engine/types';

describe('códigos de build compartibles (AZR1)', () => {
  it('exporta e importa una build conservando objetos, habilidades y nombre', () => {
    const original = JSON.parse(JSON.stringify(presetTeam('5v5', 'a')[0])) as Build;
    original.name = 'Tanque de prueba · Áé';
    const code = encodeBuildCode(original);
    expect(code.startsWith('AZR1.')).toBe(true);
    expect(code).not.toMatch(/[+/=]/);
    const decoded = decodeBuildCode(code);
    expect(decoded).toEqual({ ...original, id: undefined });
    expect(decoded.weapon).toBe(original.weapon);
    expect(decoded.abilities).toEqual(original.abilities);
    // Acepta espacios/saltos de línea al pegar el código.
    expect(decodeBuildCode('\n  ' + code.slice(0, 20) + '\n' + code.slice(20) + '  ')).toEqual(decoded);
  });

  it('rechaza códigos sin prefijo, corruptos, con versión rara o con builds inválidas', () => {
    expect(() => decodeBuildCode('hola')).toThrow(/AZR1/);
    expect(() => decodeBuildCode('AZR1.')).toThrow(/vacío/);
    expect(() => decodeBuildCode('AZR1.@@@')).toThrow(/corrupto|incompatible/);
    const bad = JSON.parse(JSON.stringify(presetTeam('5v5', 'a')[0])) as Build;
    bad.abilities.q = 'HABILIDAD_INEXISTENTE';
    const code = encodeBuildCode(bad);
    expect(() => decodeBuildCode(code)).toThrow(/no es válida/);
  });
});
