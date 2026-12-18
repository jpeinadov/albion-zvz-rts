import { Crown, Heart, Shield, Sparkles, Swords, Target } from 'lucide-react';
import { dataset } from '../data';
import type { BossData } from '../data/types';
import { BOSS_SCALES } from '../engine/bosses';
import type { BossTeamSize } from '../engine/types';
import { SpellIcon } from './icons';
import { assetUrl } from './assetUrl';

export const BOSS_LIST: BossData[] = Object.values(dataset.bosses);

function fmt(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2).replace('.', ',') + ' M';
  if (n >= 1_000) return Math.round(n / 1000) + ' k';
  return String(Math.round(n));
}

/** Selector de jefe PvE con retrato oficial local, estadísticas y habilidades. */
export function BossPicker({ bossId, size, onSelect }: { bossId: string; size: BossTeamSize; onSelect: (id: string) => void }) {
  const selected = dataset.bosses[bossId] ?? BOSS_LIST[0];
  const scale = BOSS_SCALES[size];
  return (
    <div className="boss-picker">
      <div className="boss-grid" role="radiogroup" aria-label="Jefe PvE">
        {BOSS_LIST.map((b) => (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={b.id === selected.id}
            className={'boss-card' + (b.id === selected.id ? ' active' : '')}
            onClick={() => onSelect(b.id)}
          >
            <span className="boss-card-portrait"><img src={assetUrl('bosses/' + b.icon)} alt="" width={52} height={52} draggable={false} loading="lazy" /></span>
            <span className="boss-card-text">
              <strong>{b.name.es}</strong>
              <small>{b.role.es} · T{b.tier} {b.dangerState}</small>
            </span>
          </button>
        ))}
      </div>
      <div className="boss-detail panel-inset">
        <div className="boss-detail-head">
          <img className="boss-detail-portrait" src={assetUrl('bosses/' + selected.icon)} alt={selected.name.es} width={70} height={70} draggable={false} />
          <div>
            <div className="boss-kicker"><Crown size={13} /> Jefe de encuentro · {selected.dangerState} · T{selected.tier}</div>
            <h3>{selected.name.es}</h3>
            <p>{selected.role.es} · {size} vs Jefe · HP efectiva <strong>{fmt(selected.hp * scale.hp)}</strong> · daño ×{scale.dmg.toFixed(2)}</p>
          </div>
        </div>
        <div className="boss-stats">
          <span><Heart size={12} /> {fmt(selected.hp)} HP base</span>
          <span><Shield size={12} /> {Math.round(selected.armor)} / {Math.round(selected.magicResistance)} arm./RM</span>
          <span><Target size={12} /> {fmt(selected.attackDamage)} daño {selected.attackType !== 'none' ? selected.attackType : 'por hechizos'}</span>
          <span><Sparkles size={12} /> {Math.round(selected.abilityPower)} poder de habilidad</span>
          <span><Swords size={12} /> {selected.moveSpeed > 0 ? selected.moveSpeed.toFixed(1) + ' m/s' : 'inmóvil'}</span>
        </div>
        <div className="boss-abilities">
          {selected.abilities.map((ab) => (
            <div key={ab.key} className="boss-ability" title={(ab.label ?? ab.name).es}>
              <SpellIcon spellId={ab.spellId} size={34} />
              <span>
                <strong>{(ab.label ?? ab.name).es}</strong>
                <small>{formatCooldown(ab.cooldown)} s · {(ab.label ?? ab.name).en}</small>
              </span>
            </div>
          ))}
        </div>
        <p className="muted small">
          Encuentro adaptado: las habilidades del jefe proceden de su IA real en <code>mobs.json</code> y se ejecutan con el intérprete del simulador.
          El HP y el daño se escalan para que los modos 1vBoss, 5vBoss, 10vBoss y 20vBoss sean progresivos.
        </p>
      </div>
    </div>
  );
}

function formatCooldown(v: number): string {
  return v.toFixed(v < 10 ? 1 : 0).replace('.0', '');
}
