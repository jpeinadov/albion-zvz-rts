import { describe, expect, it } from 'vitest';
import { spells } from '../src/data';
import {
  baseCooldown, channelDuration, channelTiming, previewSpell, targetingInfo,
} from '../src/engine/spellmath';
import { BUILD_PRESETS, cloneBuild } from '../src/engine/presets';
import { World } from '../src/engine/world';
import type { Build } from '../src/engine/types';

function casterBuild(q: string): Build {
  const b = cloneBuild(BUILD_PRESETS.brawler.build);
  b.abilities.q = q;
  return b;
}
function setup(q: string, enemies = 1) {
  const w = new World({
    mode: '5v5', mapId: 'highland-crossing', seed: 51, maxDuration: 60,
    teams: { a: [casterBuild(q)], b: Array.from({ length: enemies }, () => cloneBuild(BUILD_PRESETS.mace.build)) },
  });
  for (const u of w.units) { u.order = 'hold'; u.energy = u.stats.maxEnergy; }
  const caster = w.units.find((u) => u.team === 0)!;
  const foes = w.units.filter((u) => u.team === 1);
  caster.pos = { x: 6, y: 13 };
  foes.forEach((f) => { f.pos = { x: 10, y: 13 }; });
  return { w, caster, foes };
}
const SOURCE = { itemId: 'T7_W', slot: 'weapon' as const, abilityPower: 100, itemPower: 1000, damageGrowth: 1.0918, ccGrowth: 1.0564 };

describe('cooldowns: valores del cliente y medición en batalla', () => {
  it('usa recastdelay del cliente, incluido 0 (sin enfriamiento), sin inventar 12 s', () => {
    // Habilidades Q sin enfriamiento (solo limitadas por su tiempo de casteo/energía).
    expect(baseCooldown(spells.FIRESTAFFBOLT2)).toBe(0);
    expect(baseCooldown(spells.ICESHARD)).toBe(0);
    expect(baseCooldown(spells.SHAPE_Q_CAST)).toBe(0);
    expect(baseCooldown(spells.MIMIC)).toBe(0);
    // Combos: el enfriamiento base es recastdelay y el de castigo es timeoutcooldown.
    expect(baseCooldown(spells.RENDINGCOMBO)).toBe(0);
    expect(baseCooldown(spells.HOLYSHIELD)).toBe(0);
    expect(baseCooldown(spells.SPEEDSHOT2)).toBe(10);
    // Enfriamientos normales.
    expect(baseCooldown(spells.SUNDERSHOT)).toBe(7);
    expect(baseCooldown(spells.AXESMASH)).toBe(15);
    expect(baseCooldown(spells.FROSTBEAM)).toBe(15);
    expect(baseCooldown(spells.ARROWRAIN)).toBe(15);
    expect(baseCooldown(spells.FIREARTILLERY)).toBe(15);
    expect(baseCooldown(spells.BURNINGARROWS)).toBe(20);
    expect(baseCooldown(spells.RESURRECTION)).toBe(30);
    // Vista previa: 0 s real para Fire Bolt / Ice Shard; CDR aplicada con x/(1−x); ventana de combo.
    expect(previewSpell('FIRESTAFFBOLT2', SOURCE).cooldown).toBe(0);
    expect(previewSpell('ICESHARD', SOURCE).cooldown).toBe(0);
    const cdrPreview = previewSpell('SUNDERSHOT', SOURCE, { cooldownReduction: 0.2, castTimeReduction: 0, energyCostReduction: 0 });
    expect(cdrPreview.cooldown).toBeCloseTo(5.6, 5);
    const comboPreview = previewSpell('SPEEDSHOT2', SOURCE);
    expect(comboPreview.cooldown).toBeCloseTo(10, 5);
    expect(comboPreview.comboWindow).toBeCloseTo(4, 5);
    expect(comboPreview.cooldownAfterWindow).toBeCloseTo(6, 5);
    const shieldPreview = previewSpell('HOLYSHIELD', SOURCE);
    expect(shieldPreview.cooldown).toBe(0);
    expect(shieldPreview.comboWindow).toBeCloseTo(4, 5);
    expect(shieldPreview.cooldownAfterWindow).toBeCloseTo(21, 5);
  });

  it('Fire Bolt (0 s de enfriamiento) se puede relanzar en cuanto termina su casteo de 0,8 s', () => {
    const { w, caster, foes } = setup('FIRESTAFFBOLT2');
    const foe = foes[0];
    foe.pos = { x: 10, y: 13 }; // a 4 m (alcance 13)
    caster.energy = 999;
    caster.stats.maxEnergy = 999;
    const starts: number[] = [];
    for (let i = 0; i < 60; i++) {
      if (!caster.casting && caster.abilities.q.cooldown.remaining <= 0.001) {
        if (w.castAbility(caster, 'q', undefined, foe.id)) starts.push(w.time);
      }
      w.step(0.05);
    }
    // 3 casteos completos (0; 0,8; 1,6) y el cuarto iniciado en 2,4 s.
    expect(starts.length).toBe(4);
    expect(starts[0]).toBeCloseTo(0, 5);
    expect(starts[1]).toBeCloseTo(0.8, 5);
    expect(starts[2]).toBeCloseTo(1.6, 5);
    expect(starts[3]).toBeCloseTo(2.4, 5);
    expect(caster.statsTotals.damageDealt).toBeGreaterThan(0);
  });

  it('mide el enfriamiento exacto desde el inicio del casteo y respeta la reducción de enfriamiento', () => {
    // Sunder Shot: casteo 1 s, enfriamiento 7 s. El enfriamiento empieza al iniciar el casteo.
    const { w, caster, foes } = setup('SUNDERSHOT');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    foes[0].pos = { x: 9, y: 13 };
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(true);
    expect(caster.abilities.q.cooldown.total).toBeCloseTo(7, 6);
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(7, 6);
    for (let i = 0; i < 20; i++) w.step(0.05); // t = 1,0 s: termina el casteo
    expect(caster.casting).toBeNull();
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(6, 4);
    for (let i = 0; i < 118; i++) w.step(0.05); // t = 6,9 s: aún bloqueada
    expect(w.time).toBeCloseTo(6.9, 4);
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(0.1, 4);
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(false);
    w.step(0.05); w.step(0.05); // t = 7,0 s
    expect(w.time).toBeCloseTo(7.0, 4);
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(true);
    // Con 20 % de CDR: 7 s → 7/(1+0,2/0,8) = 5,6 s.
    const b = setup('SUNDERSHOT');
    b.caster.energy = 999; b.caster.stats.maxEnergy = 999;
    b.caster.stats.cooldownReduction = 0.2;
    b.foes[0].pos = { x: 9, y: 13 };
    expect(b.w.castAbility(b.caster, 'q', undefined, b.foes[0].id)).toBe(true);
    expect(b.caster.abilities.q.cooldown.total).toBeCloseTo(5.6, 5);
    for (let i = 0; i < 111; i++) b.w.step(0.05); // t = 5,55 s
    b.caster.casting = null; // (el casteo ya terminó en 1 s; aislar el enfriamiento)
    expect(b.w.castAbility(b.caster, 'q', undefined, b.foes[0].id)).toBe(false);
    b.w.step(0.05); // t = 5,6 s
    expect(b.w.castAbility(b.caster, 'q', undefined, b.foes[0].id)).toBe(true);
  });
});

describe('tiempo de casteo medido por ticks', () => {
  it('ejecuta el efecto exactamente al completar el castingtime (0,4 s = 8 ticks)', () => {
    const { w, caster, foes } = setup('AXESMASH');
    const foe = foes[0];
    foe.pos = { x: 8, y: 13 };
    expect(w.castAbility(caster, 'q', undefined, foe.id)).toBe(true);
    expect(w.castAbility(caster, 'q', undefined, foe.id)).toBe(false); // ya está casteando
    expect(caster.casting!.remaining).toBeCloseTo(0.4, 6);
    expect(caster.casting!.total).toBeCloseTo(0.4, 6);
    for (let i = 0; i < 7; i++) w.step(0.05);
    expect(caster.statsTotals.damageDealt).toBe(0);
    expect(caster.casting).not.toBeNull();
    expect(caster.casting!.remaining).toBeCloseTo(0.05, 5);
    w.step(0.05);
    expect(caster.casting).toBeNull();
    expect(caster.statsTotals.damageDealt).toBeGreaterThan(0);
    expect(w.time).toBeCloseTo(0.4, 5);
  });

  it('aplica la reducción de tiempo de casteo (0,4 s × 0,75 = 0,3 s = 6 ticks)', () => {
    const { w, caster, foes } = setup('AXESMASH');
    const foe = foes[0];
    foe.pos = { x: 8, y: 13 };
    caster.stats.castTimeReduction = 0.25;
    const p = previewSpell('AXESMASH', SOURCE, { cooldownReduction: 0, castTimeReduction: 0.25, energyCostReduction: 0 });
    expect(p.castTime).toBeCloseTo(0.3, 6);
    expect(p.actionLabelEs).toContain('0,3');
    expect(w.castAbility(caster, 'q', undefined, foe.id)).toBe(true);
    expect(caster.casting!.total).toBeCloseTo(0.3, 5);
    for (let i = 0; i < 5; i++) w.step(0.05);
    expect(caster.statsTotals.damageDealt).toBe(0);
    w.step(0.05);
    expect(caster.casting).toBeNull();
    expect(caster.statsTotals.damageDealt).toBeGreaterThan(0);
  });

  it('en un lanzamiento con casteo + canalización (Artillería de fuego): 1,5 s de casteo y 3,0 s de canal', () => {
    const { w, caster, foes } = setup('FIREARTILLERY');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    foes[0].pos = { x: 10, y: 13 };
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(true);
    expect(caster.abilities.q.cooldown.total).toBeCloseTo(15, 5);
    expect(caster.casting!.channel).toBeFalsy();
    expect(caster.casting!.total).toBeCloseTo(1.5, 5);
    for (let i = 0; i < 29; i++) w.step(0.05); // t = 1,45 s
    expect(caster.casting).not.toBeNull();
    expect(caster.casting!.channel).toBeFalsy();
    w.step(0.05); // t = 1,5 s: empieza la canalización
    expect(w.time).toBeCloseTo(1.5, 4);
    expect(caster.casting?.channel).toBeTruthy();
    expect(caster.casting!.total).toBeCloseTo(3.0, 5);
    // El primer pulso (initialeffectinterval = 0) se ejecuta al iniciar la canalización: quedan 2.
    expect(caster.casting!.channel!.remainingTicks).toBe(2);
    for (let i = 0; i < 59; i++) w.step(0.05); // t = 4,45 s
    expect(caster.casting?.channel).toBeTruthy();
    expect(caster.casting!.channel!.remainingTicks).toBe(1);
    w.step(0.05); // t = 4,5 s: fin de la canalización
    expect(caster.casting).toBeNull();
    expect(w.time).toBeCloseTo(4.5, 4);
    // El enfriamiento de 15 s corre desde el inicio del casteo: quedan 10,5 s.
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(10.5, 4);
  });
});

describe('canalización: duración total, pulsos y retardo de impacto', () => {
  it('calcula la duración de canalización del cliente: initial + (pulsos − 1) × intervalo', () => {
    const cases: Array<[string, number, number, number, number]> = [
      // id, pulsos, intervalo, initial, duración total esperada (contrastada con All Things Albion)
      ['FROSTBEAM', 10, 0.3, 0, 2.7],
      ['ARROWRAIN', 4, 0.5, 0, 1.5],
      ['FIREARTILLERY', 3, 1.5, 0, 3.0],
      ['HAMMER_TREMOR', 7, 0.2, 0.4, 1.6],
      ['VOID', 5, 1, 0, 4.0],
      ['FROST_TARGETED_CHANNEL', 6, 0.4, 0.2, 2.2],
      ['EMPOWERBEAM', 20, 0.25, 0, 4.75],
      ['HEALINGBEAM', 7, 0.5, 0, 3.0],
      ['WINDWALL', 7, 1, 0, 6.0],
      ['AUTOFIRE2', 6, 0.3, 0, 1.5],
      ['PUMMELING_STRIKES', 6, 0.5, 0, 2.5],
    ];
    for (const [id, ticks, interval, initial, duration] of cases) {
      const ch = channelTiming(spells[id]);
      expect(ch, id).toBeTruthy();
      expect(ch!.ticks, id).toBe(ticks);
      expect(ch!.interval, id).toBeCloseTo(interval, 5);
      expect(ch!.initial, id).toBeCloseTo(initial, 5);
      expect(ch!.duration, id).toBeCloseTo(duration, 5);
      expect(channelDuration(spells[id]), id).toBeCloseTo(duration, 5);
      const info = targetingInfo(spells[id])!;
      expect(info.channel!.duration, id).toBeCloseTo(duration, 5);
      expect(info.actionLabelEs, id).toContain('Canalización');
      expect(info.actionLabelEs.replace(/,/g, '.'), id).toContain(String(duration));
    }
    expect(channelDuration(spells.AXESMASH)).toBe(0);
  });

  it('Frost Beam: 10 pulsos en 2,7 s (cada 0,3 s) y la canalización termina justo en el último pulso', () => {
    const { w, caster, foes } = setup('FROSTBEAM');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    foes[0].pos = { x: 10, y: 13 }; // fuera del alcance de autoataque cuerpo a cuerpo tras canalizar
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(true);
    expect(caster.casting?.channel).toBeTruthy();
    expect(caster.casting!.total).toBeCloseTo(2.7, 5);
    // El primer pulso (initialeffectinterval = 0) ya se ha ejecutado al iniciar la canalización.
    expect(caster.casting!.channel!.remainingTicks).toBe(9);
    const tickTimes: number[] = [];
    let lastDmg = caster.statsTotals.damageDealt;
    if (lastDmg > 0) tickTimes.push(0); // primer pulso inmediato (initialeffectinterval = 0)
    for (let i = 0; i < 60; i++) {
      w.step(0.05);
      const now = caster.statsTotals.damageDealt;
      if (now > lastDmg + 1e-6) { tickTimes.push(w.time); lastDmg = now; }
      if (i === 52) expect(caster.casting?.channel, 't=2.65 aún canalizando').toBeTruthy(); // t = 2.65 s
    }
    expect(tickTimes.length).toBe(10);
    for (let k = 0; k < 10; k++) expect(Math.abs(tickTimes[k] - k * 0.3), 'pulso ' + (k + 1)).toBeLessThanOrEqual(0.051);
    expect(caster.casting).toBeNull();
    expect(w.time).toBeGreaterThanOrEqual(2.7 - 1e-6);
  });

  it('Lluvia de flechas: canaliza 1,5 s (4 disparos cada 0,5 s) y cada ráfaga impacta 0,5 s después (hitdelay)', () => {
    const { w, caster, foes } = setup('ARROWRAIN');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    foes[0].pos = { x: 10, y: 13 }; // dentro del radio 5 del punto señalado
    expect(w.castAbility(caster, 'q', { x: 10, y: 13 })).toBe(true);
    expect(caster.casting?.channel).toBeTruthy();
    expect(caster.casting!.total).toBeCloseTo(1.5, 5);
    const hitTimes: number[] = [];
    let lastDmg = caster.statsTotals.damageDealt;
    let channelEndedAt: number | null = null;
    for (let i = 0; i < 55; i++) {
      w.step(0.05);
      const now = caster.statsTotals.damageDealt;
      if (now > lastDmg + 1e-6) { hitTimes.push(w.time); lastDmg = now; }
      if (!caster.casting && channelEndedAt === null) channelEndedAt = w.time;
    }
    // El canal dura 1,5 s; las 4 ráfagas (lanzadas en 0, 0,5, 1,0 y 1,5 s) impactan en 0,5, 1,0, 1,5 y 2,0 s.
    expect(channelEndedAt).not.toBeNull();
    expect(channelEndedAt!).toBeCloseTo(1.5, 2);
    expect(hitTimes.length).toBe(4);
    const expected = [0.5, 1.0, 1.5, 2.0];
    for (let k = 0; k < 4; k++) expect(Math.abs(hitTimes[k] - expected[k]), 'ráfaga ' + (k + 1)).toBeLessThanOrEqual(0.051);
    expect(hitTimes[3]).toBeGreaterThan(1.5); // el último impacto ocurre tras terminar la canalización
  });

  it('Temblor sísmico: 7 pulsos entre 0,4 y 1,6 s; solo golpea en los pulsos 1, 3 y 7 (IfChannelTick)', () => {
    const { w, caster, foes } = setup('HAMMER_TREMOR');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    caster.pos = { x: 6, y: 13 };
    foes[0].pos = { x: 10, y: 13 }; // a 4 m del lanzador y en el punto señalado (radio pequeño 3 m y grande 5 m)
    expect(w.castAbility(caster, 'q', { x: 10, y: 13 })).toBe(true);
    expect(caster.casting?.channel).toBeTruthy();
    expect(caster.casting!.total).toBeCloseTo(1.6, 5);
    expect(caster.casting!.channel!.initial).toBeCloseTo(0.4, 5);
    const hitTimes: number[] = [];
    let lastDmg = caster.statsTotals.damageDealt;
    for (let i = 0; i < 40; i++) {
      w.step(0.05);
      const now = caster.statsTotals.damageDealt;
      if (now > lastDmg + 1e-6) { hitTimes.push(w.time); lastDmg = now; }
    }
    // Pulsos 1, 3 y 7 → tiempos 0,4 s, 0,8 s y 1,6 s.
    expect(hitTimes.length).toBe(3);
    expect(hitTimes[0]).toBeCloseTo(0.4, 2);
    expect(hitTimes[1]).toBeCloseTo(0.8, 2);
    expect(hitTimes[2]).toBeCloseTo(1.6, 2);
    expect(caster.casting).toBeNull();
  });

  it('Pummeling Strikes: casteo 0,5 s + canalización 2,5 s; el área persistente pulsa 10 veces cada 0,25 s', () => {
    const { w, caster, foes } = setup('PUMMELING_STRIKES');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    caster.pos = { x: 6, y: 13 };
    foes[0].pos = { x: 10, y: 13 }; // en el cono (4–17 m)
    expect(w.castAbility(caster, 'q', { x: 14, y: 13 })).toBe(true); // dirección hacia el enemigo
    expect(caster.casting).toBeTruthy();
    expect(caster.casting!.channel).toBeFalsy(); // primero el casteo de 0,5 s
    expect(caster.casting!.total).toBeCloseTo(0.5, 5);
    const hitTimes: number[] = [];
    let lastDmg = caster.statsTotals.damageDealt;
    let sawChannel = false;
    let channelEndedAt: number | null = null;
    for (let i = 0; i < 75; i++) {
      w.step(0.05);
      if (caster.casting?.channel) sawChannel = true;
      const now = caster.statsTotals.damageDealt;
      if (now > lastDmg + 1e-6) { hitTimes.push(w.time); lastDmg = now; }
      if (sawChannel && !caster.casting && channelEndedAt === null) channelEndedAt = w.time;
    }
    expect(sawChannel).toBe(true);
    expect(channelEndedAt).not.toBeNull();
    // Casteo 0,5 s + canalización 2,5 s = 3,0 s.
    expect(channelEndedAt!).toBeCloseTo(3.0, 2);
    expect(hitTimes.length).toBe(10);
    // Pulsos del área: initial 0,1 s + k × 0,25 s desde el inicio de la canalización (t = 0,5 s).
    expect(hitTimes[0]).toBeGreaterThanOrEqual(0.55);
    for (let k = 1; k < hitTimes.length; k++) {
      const gap = hitTimes[k] - hitTimes[k - 1];
      expect(Math.abs(gap - 0.25), 'intervalo pulso ' + k).toBeLessThanOrEqual(0.051);
    }
    expect(hitTimes[hitTimes.length - 1]).toBeLessThanOrEqual(3.05);
  });


  it('en una partida por turnos (WEGO): casteo/canalización y enfriamiento solo avanzan durante la resolución de 2,0 s', () => {
    const { w, caster, foes } = setup('FROSTBEAM');
    caster.energy = 999; caster.stats.maxEnergy = 999;
    foes[0].pos = { x: 10, y: 13 };
    // Turno 1: se aplica la orden de canalizar Rayo de hielo (2,7 s) y se resuelven 40 ticks (2,0 s).
    w.beginTurnResolution();
    expect(w.castAbility(caster, 'q', undefined, foes[0].id)).toBe(true);
    expect(caster.casting!.total).toBeCloseTo(2.7, 5);
    // Durante la resolución no puede lanzar otra habilidad (una acción por turno).
    for (let i = 0; i < 40 && !w.result; i++) w.step(0.05);
    w.endTurnResolution();
    expect(w.time).toBeCloseTo(2.0, 4);
    expect(caster.casting?.channel).toBeTruthy(); // aún quedan 0,7 s de canalización
    expect(caster.casting!.channel!.remainingTicks).toBe(3); // pulsos en 2,1; 2,4 y 2,7 s
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(13.0, 4); // 15 − 2,0 s
    // Planificación congelada: el tiempo y la canalización no avanzan.
    const timeFrozen = w.time;
    const remTicksFrozen = caster.casting!.channel!.remainingTicks;
    const dmgFrozen = caster.statsTotals.damageDealt;
    for (let i = 0; i < 10; i++) { /* sin step: mundo congelado */ }
    expect(w.time).toBe(timeFrozen);
    expect(caster.casting!.channel!.remainingTicks).toBe(remTicksFrozen);
    expect(caster.statsTotals.damageDealt).toBe(dmgFrozen);
    // Turno 2: 14 ticks (0,7 s) completan la canalización a los 2,7 s acumulados.
    w.beginTurnResolution();
    for (let i = 0; i < 14; i++) w.step(0.05);
    expect(w.time).toBeCloseTo(2.7, 4);
    expect(caster.casting).toBeNull();
    // El enfriamiento sigue corriendo: a los 2,7 s quedan 12,3 s de 15 s.
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(12.3, 4);
    for (let i = 0; i < 26; i++) w.step(0.05); // completar los 40 ticks del turno 2 (t = 4,0 s)
    w.endTurnResolution();
    expect(w.time).toBeCloseTo(4.0, 4);
    expect(caster.abilities.q.cooldown.remaining).toBeCloseTo(11.0, 4);
  });
});
