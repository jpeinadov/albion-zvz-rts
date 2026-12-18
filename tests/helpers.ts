import { AIController } from '../src/engine/ai';
import type { Build, GameMode } from '../src/engine/types';
import { World } from '../src/engine/world';

export const BattleLog = {};

export interface RunOptions {
  aDifficulty?: 'normal' | 'easy';
  bDifficulty?: 'normal' | 'easy';
}

export function runAiBattle(mode: GameMode, a: Build[], b: Build[], seed: number, maxDuration = 300, opts: RunOptions = {}): World {
  const w = new World({
    mode, mapId: 'highland-crossing', seed, maxDuration,
    teams: { a: JSON.parse(JSON.stringify(a)) as Build[], b: JSON.parse(JSON.stringify(b)) as Build[] },
  });
  const aiA = new AIController(0, w, { difficulty: opts.aDifficulty ?? 'normal' });
  const aiB = new AIController(1, w, { difficulty: opts.bDifficulty ?? 'normal' });
  let guard = 0;
  while (!w.result && w.time < maxDuration && guard < maxDuration / 0.05 + 5) {
    aiA.tick();
    aiB.tick();
    w.step(0.05);
    guard++;
  }
  return w;
}
