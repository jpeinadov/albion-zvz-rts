import { useEffect, useState } from 'react';
import { ChevronDown, Skull } from 'lucide-react';
import { dataset } from '../data';
import type { BattleSummaryRow, TeamId } from '../engine/types';
import type { World } from '../engine/world';
import { SpellIcon, ItemIcon } from './icons';
import { assetUrl } from './assetUrl';

const fmtInt = (n: number) => Math.round(n).toLocaleString('es-ES');
const fmtRate = (n: number) => Math.round(n).toLocaleString('es-ES');

const PREFS_KEY = 'albion-zvz-summary-prefs-v1';
type SortKey = 'damage' | 'dps' | 'healing' | 'taken' | 'name';
type TeamFilter = 'both' | 'mine' | 'rival';

interface SummaryPrefs { sort: SortKey; filter: TeamFilter; }

function loadPrefs(): SummaryPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<SummaryPrefs>;
    const sort = ['damage', 'dps', 'healing', 'taken', 'name'].includes(String(raw.sort)) ? raw.sort as SortKey : 'damage';
    const filter = ['both', 'mine', 'rival'].includes(String(raw.filter)) ? raw.filter as TeamFilter : 'both';
    return { sort, filter };
  } catch {
    return { sort: 'damage', filter: 'both' };
  }
}

function shortName(name: string): string {
  return name.length > 24 ? name.slice(0, 23) + '…' : name;
}

function abilityLabel(a: BattleSummaryRow['abilities'][number]): string {
  if (a.spellId === 'AUTO') return 'Ataque básico';
  if (a.name && a.name !== a.spellId) return a.name;
  const sp = dataset.spells[a.spellId];
  return sp ? (sp.name.es || sp.name.en || a.spellId) : a.name || a.spellId;
}

function sortRows(list: BattleSummaryRow[], sort: SortKey): BattleSummaryRow[] {
  return list.slice().sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'healing') return b.healing - a.healing || b.hps - a.hps || a.name.localeCompare(b.name);
    if (sort === 'taken') return b.damageTaken - a.damageTaken || b.dtps - a.dtps || a.name.localeCompare(b.name);
    if (sort === 'dps') return b.dps - a.dps || b.damage - a.damage || a.name.localeCompare(b.name);
    return b.damage - a.damage || b.dps - a.dps || a.name.localeCompare(b.name);
  });
}

export function BattleSummaryPanel({ world, localTeam }: { world: World; localTeam: TeamId }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<SummaryPrefs>(loadPrefs);
  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ }
  }, [prefs]);

  const rows = world.battleSummary();
  const elapsed = Math.max(1, world.result?.duration ?? world.time);
  const maxDamage = Math.max(1, ...rows.map((r) => r.damage));
  const maxHealing = Math.max(1, ...rows.map((r) => r.healing));
  const maxTaken = Math.max(1, ...rows.map((r) => r.damageTaken));
  const visibleTeams: TeamId[] = prefs.filter === 'mine' ? [localTeam] : prefs.filter === 'rival' ? [(1 - localTeam) as TeamId] : [0, 1];
  const teams = visibleTeams.map((team) => {
    const list = sortRows(rows.filter((r) => r.team === team), prefs.sort);
    return {
      team,
      list,
      damage: list.reduce((s, r) => s + r.damage, 0),
      healing: list.reduce((s, r) => s + r.healing, 0),
      overheal: list.reduce((s, r) => s + r.overheal, 0),
      shieldAbsorbed: list.reduce((s, r) => s + r.shieldAbsorbed, 0),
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
    const pct = (value: number, max: number) => Math.max(0, Math.min(100, (value / max) * 100)) + '%';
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
            <i><b style={{ width: pct(row.damage, maxDamage) }} /></i>
          </div>
          <div className="sum-metric heal" title={'Curación eficaz y HPS (curación por segundo de combate)' + (row.overheal > 0 ? ' · Overheal: ' + fmtInt(row.overheal) : '')}>
            <span>Curación</span>
            <strong>{fmtInt(row.healing)}</strong>
            <em>{fmtRate(row.hps)} HPS</em>
            <i><b style={{ width: pct(row.healing, maxHealing) }} /></i>
          </div>
          <div className="sum-metric taken" title={'Daño recibido y DTPS (daño recibido por segundo de combate)' + (row.shieldAbsorbed > 0 ? ' · Escudos absorbidos: ' + fmtInt(row.shieldAbsorbed) : '')}>
            <span>Recibido</span>
            <strong>{fmtInt(row.damageTaken)}</strong>
            <em>{fmtRate(row.dtps)} DTPS</em>
            <i><b style={{ width: pct(row.damageTaken, maxTaken) }} /></i>
          </div>
        </div>
        {(row.overheal > 0 || row.shieldAbsorbed > 0) && (
          <div className="sum-extra-row">
            {row.overheal > 0 && <span className="overheal" title="Curación desperdiciada por exceder la vida máxima del objetivo">Overheal <strong>{fmtInt(row.overheal)}</strong></span>}
            {row.shieldAbsorbed > 0 && <span className="absorbed" title="Daño absorbido por escudos aplicados por esta unidad">Escudos <strong>{fmtInt(row.shieldAbsorbed)}</strong></span>}
          </div>
        )}
        {open && (
          <div className="sum-abilities">
            {row.abilities.length === 0 && <div className="muted small">Sin daño, curación, escudos ni lanzamientos registrados todavía para esta unidad.</div>}
            {row.abilities.map((a) => {
              const known = !!dataset.spells[a.spellId];
              return (
                <div className="sum-ability" key={a.spellId || a.name}>
                  {known ? <SpellIcon spellId={a.spellId} size={18} /> : <span className={'sum-ability-glyph ' + (a.healing > a.damage ? 'heal' : 'dmg')}>{a.healing > a.damage ? '✚' : '✦'}</span>}
                  <span className="sum-ability-name" title={abilityLabel(a) + ' · ' + a.casts + ' lanzamientos · ' + a.hits + ' impactos' + (a.overheal > 0 ? ' · overheal ' + fmtInt(a.overheal) : '') + (a.shieldAbsorbed > 0 ? ' · escudos absorbidos ' + fmtInt(a.shieldAbsorbed) : '')}>{abilityLabel(a)}</span>
                  <span className="sum-ability-num">
                    {a.damage > 0 && <b className="dmg" title="Daño infligido">{fmtInt(a.damage)}</b>}
                    {a.healing > 0 && <b className="heal" title="Curación eficaz">{fmtInt(a.healing)}</b>}
                    {a.shieldAbsorbed > 0 && <b className="absorb" title="Daño absorbido por escudo">{fmtInt(a.shieldAbsorbed)}</b>}
                    {a.overheal > 0 && <b className="overheal" title="Overheal (curación desperdiciada)">+{fmtInt(a.overheal)} OH</b>}
                  </span>
                </div>
              );
            })}
            <div className="sum-abilities-foot">
              Lanzamientos: {casts} · Impactos: {hits}{row.ccSeconds > 0 ? ' · CC: ' + row.ccSeconds.toFixed(1) + ' s' : ''}{row.kills > 0 ? ' · Bajas: ' + row.kills : ''}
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
        <span className="sum-defs" title="Métricas por segundo sobre el tiempo de combate transcurrido">DPS = daño/s · HPS = curación/s · DTPS = daño recibido/s</span>
      </div>
      <div className="sum-controls" role="group" aria-label="Filtros y orden del resumen">
        <div className="sum-filter" role="group" aria-label="Filtrar por equipo">
          {([['both', 'Ambos'], ['mine', 'Mi equipo'], ['rival', 'Rival']] as Array<[TeamFilter, string]>).map(([key, label]) => (
            <button key={key} type="button" className={prefs.filter === key ? 'active' : ''} aria-pressed={prefs.filter === key} onClick={() => setPrefs((p) => ({ ...p, filter: key }))}>{label}</button>
          ))}
        </div>
        <select
          className="sum-sort"
          value={prefs.sort}
          aria-label="Ordenar jugadores"
          title="Ordenar jugadores dentro de cada equipo"
          onChange={(e) => setPrefs((p) => ({ ...p, sort: e.target.value as SortKey }))}
        >
          <option value="damage">Ordenar: Daño</option>
          <option value="dps">Ordenar: DPS</option>
          <option value="healing">Ordenar: Curación</option>
          <option value="taken">Ordenar: Recibido</option>
          <option value="name">Ordenar: Nombre</option>
        </select>
      </div>
      {teams.map((t) => (
        <div key={t.team} className={'sum-team ' + (t.team === 0 ? 'blue' : 'red') + (t.team === localTeam ? ' mine' : '')}>
          <div className="sum-team-head">
            <span className={'team-tag ' + (t.team === 0 ? 'blue' : 'red')}>{t.team === 0 ? 'Azul' : 'Rojo'}</span>
            <span className="sum-team-alive">{t.alive}/{t.size} vivos</span>
            <span className="sum-team-totals">Daño {fmtInt(t.damage)} · {fmtRate(t.damage / elapsed)} DPS</span>
          </div>
          <div className="sum-team-sub">
            Curación {fmtInt(t.healing)} ({fmtRate(t.healing / elapsed)} HPS){t.overheal > 0 ? ' · Overheal ' + fmtInt(t.overheal) : ''}
          </div>
          <div className="sum-team-sub">
            Recibido {fmtInt(t.taken)} ({fmtRate(t.taken / elapsed)} DTPS){t.shieldAbsorbed > 0 ? ' · Escudos ' + fmtInt(t.shieldAbsorbed) : ''}
          </div>
          <div className="sum-team-list">{t.list.map(renderRow)}</div>
        </div>
      ))}
    </section>
  );
}
