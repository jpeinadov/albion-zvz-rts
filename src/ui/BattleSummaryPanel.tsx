import { useState } from 'react';
import { ChevronDown, Skull } from 'lucide-react';
import { dataset } from '../data';
import type { BattleSummaryRow, TeamId } from '../engine/types';
import type { World } from '../engine/world';
import { SpellIcon, ItemIcon } from './icons';
import { assetUrl } from './assetUrl';

const fmtInt = (n: number) => Math.round(n).toLocaleString('es-ES');
const fmtRate = (n: number) => Math.round(n).toLocaleString('es-ES');

function shortName(name: string): string {
  return name.length > 24 ? name.slice(0, 23) + '…' : name;
}

function abilityLabel(a: BattleSummaryRow['abilities'][number]): string {
  if (a.spellId === 'AUTO') return 'Ataque básico';
  if (a.name && a.name !== a.spellId) return a.name;
  const sp = dataset.spells[a.spellId];
  return sp ? (sp.name.es || sp.name.en || a.spellId) : a.name || a.spellId;
}

export function BattleSummaryPanel({ world, localTeam }: { world: World; localTeam: TeamId }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const rows = world.battleSummary();
  const elapsed = Math.max(1, world.result?.duration ?? world.time);
  const maxDamage = Math.max(1, ...rows.map((r) => r.damage));
  const teams = ([0, 1] as TeamId[]).map((team) => {
    const list = rows.filter((r) => r.team === team).sort((a, b) => b.damage - a.damage || b.healing - a.healing || a.name.localeCompare(b.name));
    return {
      team,
      list,
      damage: list.reduce((s, r) => s + r.damage, 0),
      healing: list.reduce((s, r) => s + r.healing, 0),
      taken: list.reduce((s, r) => s + r.damageTaken, 0),
      alive: list.filter((r) => r.alive).length,
      size: list.length,
    };
  });

  const renderRow = (row: BattleSummaryRow) => {
    const open = expanded === row.unitId;
    const unit = world.get(row.unitId);
    const bossDef = row.isBoss && unit?.bossId ? dataset.bosses[unit.bossId] : undefined;
    const casts = row.abilities.reduce((s, a) => s + a.casts, 0);
    const hits = row.abilities.reduce((s, a) => s + a.hits, 0);
    return (
      <div key={row.unitId} className={'sum-row ' + (row.team === 0 ? 'blue' : 'red') + (row.alive ? '' : ' dead') + (open ? ' open' : '')}>
        <button
          type="button"
          className="sum-row-head"
          onClick={() => setExpanded(open ? null : row.unitId)}
          aria-expanded={open}
          title={open ? 'Ocultar desglose de habilidades' : 'Ver desglose de habilidades'}
        >
          {bossDef ? <img className="sum-portrait boss" src={assetUrl('bosses/' + bossDef.icon)} alt="" width={22} height={22} draggable={false} /> : <ItemIcon id={row.weapon} size={22} />}
          <span className="sum-name">{shortName(row.name)}</span>
          {row.kills > 0 && <span className="sum-kills" title={row.kills + ' bajas'}><Skull size={11} /> {row.kills}</span>}
          {!row.alive && <span className="sum-dead-tag">Caída</span>}
          <ChevronDown size={13} className="sum-caret" />
        </button>
        <div className="sum-metrics">
          <div className="sum-metric dmg" title="Daño infligido y DPS (daño por segundo de combate)">
            <span>Daño</span>
            <strong>{fmtInt(row.damage)}</strong>
            <em>{fmtRate(row.dps)} DPS</em>
            <i><b style={{ width: Math.max(0, Math.min(100, (row.damage / maxDamage) * 100)) + '%' }} /></i>
          </div>
          <div className="sum-metric heal" title="Curación realizada y HPS (curación por segundo de combate)">
            <span>Curación</span>
            <strong>{fmtInt(row.healing)}</strong>
            <em>{fmtRate(row.hps)} HPS</em>
          </div>
          <div className="sum-metric taken" title="Daño recibido y DTPS (daño recibido por segundo de combate)">
            <span>Recibido</span>
            <strong>{fmtInt(row.damageTaken)}</strong>
            <em>{fmtRate(row.dtps)} DTPS</em>
          </div>
        </div>
        {open && (
          <div className="sum-abilities">
            {row.abilities.length === 0 && <div className="muted small">Sin daño ni curación registrados todavía para esta unidad.</div>}
            {row.abilities.map((a) => {
              const known = !!dataset.spells[a.spellId];
              return (
                <div className="sum-ability" key={a.spellId || a.name}>
                  {known ? <SpellIcon spellId={a.spellId} size={18} /> : <span className={'sum-ability-glyph ' + (a.healing > a.damage ? 'heal' : 'dmg')}>{a.healing > a.damage ? '✚' : '✦'}</span>}
                  <span className="sum-ability-name" title={abilityLabel(a) + (a.casts > 0 ? ' · ' + a.casts + ' lanzamientos' : '') + ' · ' + a.hits + ' impactos'}>{abilityLabel(a)}</span>
                  <span className="sum-ability-num">
                    {a.damage > 0 && <b className="dmg" title="Daño infligido">{fmtInt(a.damage)}</b>}
                    {a.healing > 0 && <b className="heal" title="Curación realizada">{fmtInt(a.healing)}</b>}
                  </span>
                </div>
              );
            })}
            <div className="sum-abilities-foot">
              Lanzamientos: {casts} · Impactos: {hits} · CC: {row.ccSeconds.toFixed(1)} s{row.kills > 0 ? ' · Bajas: ' + row.kills : ''}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="summary-panel" aria-label="Resumen de batalla">
      <div className="sum-head">
        <strong>Resumen de batalla</strong>
        <span>{Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')} de combate · clic en un jugador para ver habilidades</span>
      </div>
      {teams.map((t) => (
        <div key={t.team} className={'sum-team ' + (t.team === 0 ? 'blue' : 'red') + (t.team === localTeam ? ' mine' : '')}>
          <div className="sum-team-head">
            <span className={'team-tag ' + (t.team === 0 ? 'blue' : 'red')}>{t.team === 0 ? 'Azul' : 'Rojo'}</span>
            <span className="sum-team-alive">{t.alive}/{t.size} vivos</span>
            <span className="sum-team-totals">Daño {fmtInt(t.damage)} · {fmtRate(t.damage / elapsed)} DPS</span>
          </div>
          <div className="sum-team-sub">
            Curación {fmtInt(t.healing)} ({fmtRate(t.healing / elapsed)} HPS) · Recibido {fmtInt(t.taken)} ({fmtRate(t.taken / elapsed)} DTPS)
          </div>
          <div className="sum-team-list">{t.list.map(renderRow)}</div>
        </div>
      ))}
    </section>
  );
}
