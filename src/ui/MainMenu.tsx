import { useState } from 'react';
import {
  BookOpen, Crosshair, Database, Film, FlaskConical, GraduationCap, Hourglass, Info, MousePointer2, Play, ShieldCheck, Swords, Trophy, X, Zap,
} from 'lucide-react';
import { dataset } from '../data';
import { IS_STATIC_DEMO, RELEASES_URL } from '../config';
import { BOSS_EXAMPLES } from '../engine/exampleBattles';
import { SupportBadge } from './icons';
import type { GameRhythm } from '../engine/types';
import type { SavedReplay } from '../engine/storage';
import { ReplayModal } from './ReplayModal';

export function MainMenu({ onPlayAi, onPlayOnline, onOpenManual, onTutorial, onSquadExample, onBossExample, onPlayReplay, onOpenBalance }: { onPlayAi: () => void; onPlayOnline: () => void; onOpenManual: () => void; onTutorial: (rhythm: GameRhythm) => void; onSquadExample?: (rhythm: GameRhythm) => void; onBossExample?: (id: string) => void; onPlayReplay: (replay: SavedReplay) => void; onOpenBalance?: () => void }) {
  const [showInfo, setShowInfo] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showReplays, setShowReplays] = useState(false);
  const [showOnlineNotice, setShowOnlineNotice] = useState(false);
  const src = dataset.meta.source;
  return (
    <div className="menu-screen">
      <div className="menu-bg" />
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><Swords size={20} strokeWidth={2.2} /></span>
          <div>
            <strong>Albion ZvZ RTS</strong>
            <span>Simulador táctico de batallas ZvZ</span>
          </div>
        </div>
        <div className="topbar-actions">
          {IS_STATIC_DEMO && <span className="demo-pill" title="Demo estática publicada en GitHub Pages: todos los modos locales funcionan; el PvP online requiere el servidor Node incluido en los paquetes portables.">Demo estática · sin PvP online</span>}
          <button type="button" className="btn ghost small" onClick={() => setShowReplays(true)}><Film size={15} /> Replays</button>
          {onOpenBalance && <button type="button" className="btn ghost small" onClick={onOpenBalance}><FlaskConical size={15} /> Pruebas automáticas</button>}
          <button type="button" className="btn ghost small" onClick={onOpenManual}><BookOpen size={15} /> Manual de instrucciones</button>
          <button type="button" className="btn ghost small" onClick={() => setShowInfo(true)}><Info size={15} /> Datos y fidelidad</button>
        </div>
      </header>
      <main className="hero">
        <div className="hero-grid">
          <div className="hero-copy">
            <div className="hero-kicker"><span className="kicker-line" />Temporada actual · Datos oficiales del cliente</div>
            <h1>Prueba tu composición<br /><em>antes</em> de entrar al campo de batalla.</h1>
            <p className="hero-lead">
              Simulador RTS de combates ZvZ de Albion Online para 5v5, 10v10 y 20v20, y encuentros contra 8 jefes reales en 1vBoss, 5vBoss, 10vBoss y 20vBoss. Equipa a cada miembro con objetos y habilidades T7 reales, ajusta su build y dirige la batalla en tiempo real o por turnos contra la IA o contra otro jugador.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn primary big" onClick={onPlayAi}>
                <span className="btn-icon"><Play size={18} /></span>
                <span><strong>Preparar batalla contra la IA</strong><small>Elige composición, mapa y ritmo de combate</small></span>
              </button>
              <button type="button" className={'btn big' + (IS_STATIC_DEMO ? ' static-offline' : '')} onClick={() => (IS_STATIC_DEMO ? setShowOnlineNotice(true) : onPlayOnline())} title={IS_STATIC_DEMO ? 'El PvP online necesita el relay WebSocket del servidor Node; no está disponible en la demo estática de GitHub Pages' : undefined}>
                <span className="btn-icon"><Swords size={18} /></span>
                <span><strong>Duelo PvP online</strong><small>{IS_STATIC_DEMO ? 'No disponible en GitHub Pages · usa el paquete portable' : 'Crea una sala o únete con un código'}</small></span>
              </button>
              <button type="button" className="btn big tutorial-cta" onClick={() => setShowTutorial(true)}>
                <span className="btn-icon"><GraduationCap size={19} /></span>
                <span><strong>Batalla de ejemplo</strong><small>Tutorial guiado, kiteo en escuadrones y ejemplos contra jefes</small></span>
              </button>
            </div>
          </div>
          <div className="hero-emblem" aria-hidden="true">
            <div className="emblem-ring ring-outer" />
            <div className="emblem-ring ring-inner" />
            <div className="emblem-core"><Swords size={58} strokeWidth={1.5} /></div>
            <div className="emblem-tag tag-a"><span className="team-dot blue" /> Azul · 5</div>
            <div className="emblem-tag tag-b"><span className="team-dot red" /> Rojo · 5</div>
            <div className="emblem-caption">T7 · 0.0 <span>·</span> {dataset.counts.weapons} armas <span>·</span> {dataset.counts.spells} hechizos</div>
          </div>
        </div>
        <div className="feature-grid">
          <div className="feature-card">
            <div className="feature-icon"><Database size={19} /></div>
            <h3>Datos reales de ao-bin-dumps</h3>
            <p>Objetos, hechizos, jefes, transformaciones y reglas de combate compilados desde los volcados del cliente. Builds bloqueadas a T7 para comparar composiciones en igualdad de condiciones, además de 8 jefes reales para encuentros PvE.</p>
            <div className="feature-tags"><span>T7 · 0.0</span><span>{dataset.counts.weapons} armas</span><span>{dataset.counts.bosses} jefes</span><span>{dataset.counts.spells} hechizos</span></div>
          </div>
          <div className="feature-card">
            <div className="feature-icon"><ShieldCheck size={19} /></div>
            <h3>Reglas de Albion en el motor</h3>
            <p>Escalado por poder de habilidad e IP, armadura y resistencia mágica, resiliencia por foco, escalado de AoE, resistencia y repetición decreciente de CC, y tiempos de lanzamiento.</p>
            <div className="feature-tags"><span>5v5</span><span>10v10</span><span>20v20</span></div>
          </div>
          <div className="feature-card">
            <div className="feature-icon"><Crosshair size={19} /></div>
            <h3>Control RTS y PvP determinista</h3>
            <p>Selección múltiple, grupos de control, feedback visual de órdenes, habilidades Q/W/E/R/D/F, combos, pociones y canalizaciones. Autopiloto táctico programable por unidad con perfiles y reglas avanzadas, intervención Auto/Manual en caliente, dos ritmos (tiempo real y por turnos), biblioteca de equipos/builds, comparador A/B, replays y modo online determinista.</p>
            <div className="feature-tags"><span>Ratón + teclado</span><span>Salas por código</span><span>Tiempo real / Turnos</span></div>
          </div>
        </div>
      </main>
      <footer className="menu-footer">
        <span>Fuente: {src.repository.replace('https://github.com/', 'github.com/')} @ {src.commit.slice(0, 10)} · {src.commitDate?.slice(0, 10) ?? 's/f'} · {src.commitMessage}</span>
        <span>Builds comunitarias: <a className="inline-link" href="https://xescugc.github.io/albion-builds/" target="_blank" rel="noreferrer">Albion Builds · Muspelmheim</a></span>
        <span>Proyecto no afiliado a Sandbox Interactive. Uso educativo y de teoría de composiciones.</span>
      </footer>
      {showInfo && <DataInfoModal onClose={() => setShowInfo(false)} />}
      {showTutorial && <TutorialChoiceModal onClose={() => setShowTutorial(false)} onChoose={(r) => { setShowTutorial(false); onTutorial(r); }} onChooseSquad={onSquadExample ? (r) => { setShowTutorial(false); onSquadExample(r); } : undefined} onChooseBoss={onBossExample ? (id) => { setShowTutorial(false); onBossExample(id); } : undefined} />}
      {showReplays && <ReplayModal onPlay={onPlayReplay} onClose={() => setShowReplays(false)} />}
      {showOnlineNotice && <StaticOnlineModal onClose={() => setShowOnlineNotice(false)} />}
    </div>
  );
}

function StaticOnlineModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal tutorial-choice-modal">
        <header className="modal-header">
          <div>
            <h2><Swords size={22} /> PvP online no disponible en la demo estática</h2>
            <p>Esta versión de GitHub Pages sirve solo la interfaz web; no incluye el servidor Node con el relay WebSocket que necesitan las salas privadas.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="tutorial-choice-body">
          <p className="muted">En esta demo sí puedes usar:</p>
          <ul className="manual-ul">
            <li>Preparar batallas contra la IA en 5v5, 10v10 y 20v20, y encuentros 1/5/10/20 vs Jefe con los 8 jefes T8.</li>
            <li>La batalla de ejemplo guiada, el editor de builds, la biblioteca local de equipos y builds, el comparador A/B y los replays.</li>
            <li>Las pruebas automáticas de batallas y balance, el manual completo y la vista de batalla cenital/isométrica.</li>
          </ul>
          <div className="manual-callout">
            <strong>Para jugar PvP online:</strong> descarga un paquete portable para Windows, Linux o macOS desde las releases del repositorio (incluye Node y el relay; ejecuta el lanzador y abre <code>http://127.0.0.1:8877</code>) o, desde el código fuente, ejecuta <code>npm start</code>. El PvP online necesita dos clientes conectados al mismo servidor WebSocket.
          </div>
        </div>
        <footer className="modal-footer">
          <a className="btn primary" href={RELEASES_URL} target="_blank" rel="noreferrer">Ver releases</a>
          <button type="button" className="btn ghost" onClick={onClose}>Volver a la demo</button>
        </footer>
      </div>
    </div>
  );
}

function TutorialChoiceModal({ onClose, onChoose, onChooseSquad, onChooseBoss }: { onClose: () => void; onChoose: (rhythm: GameRhythm) => void; onChooseSquad?: (rhythm: GameRhythm) => void; onChooseBoss?: (id: string) => void }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal tutorial-choice-modal">
        <header className="modal-header">
          <div>
            <h2><GraduationCap size={22} /> Batallas de ejemplo</h2>
            <p>Elige una batalla guiada o un ejemplo contra jefe para aprender jugando.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="tutorial-choice-body">
          <h3 className="example-battle-title">5 vs 5 · Tutorial básico</h3>
          <p className="muted">Paso de las Tierras Altas · equipo Azul (tú) contra IA fácil. Una guía interactiva te acompaña paso a paso: seleccionar, mover, atacar, usar Q, usar E, beber una poción y ganar.</p>
          <div className="tutorial-choice-grid">
            <button type="button" className="tutorial-choice" onClick={() => onChoose('realtime')}>
              <span className="choice-icon"><Zap size={24} /></span>
              <strong>Tiempo real</strong>
              <small>La batalla avanza continua. Ideal para practicar clics, reflejos y combos Q/W/E. Incluye pausa y velocidad 2×.</small>
            </button>
            <button type="button" className="tutorial-choice" onClick={() => onChoose('turns')}>
              <span className="choice-icon"><Hourglass size={24} /></span>
              <strong>Por turnos</strong>
              <small>Piensa tus órdenes con calma y pulsa Finalizar turno: ambos equipos ejecutan 2,0 s de combate. Ideal para aprender sin prisa.</small>
            </button>
          </div>
          {onChooseSquad && (
            <>
              <h3 className="example-battle-title squad-example-title">20 vs 20 · Kiteo en escuadrones</h3>
              <p className="muted">Dos escuadrones por bando con su propio ancla («mantenerse cerca del tanque»), centro y ciclo de <strong>Cargar → Retirar/Reagrupar → Cargar</strong> según las habilidades clave listas. El autopiloto ya está activo: observa la vida y el estado de los escuadrones azules (izquierda) y rojos (derecha) en la barra superior y prueba a cambiar Ancla, Escuadrón o Auto/Manual en caliente.</p>
              <div className="tutorial-choice-grid">
                <button type="button" className="tutorial-choice squad-example-choice" onClick={() => onChooseSquad('realtime')}>
                  <span className="choice-icon"><Zap size={24} /></span>
                  <strong>Ejemplo de kiteo · Tiempo real</strong>
                  <small>20v20 con dos escuadrones independientes (Alfa y Bravo) en el Paso de las Tierras Altas. Pausa y 2× disponibles.</small>
                </button>
                <button type="button" className="tutorial-choice squad-example-choice" onClick={() => onChooseSquad('turns')}>
                  <span className="choice-icon"><Hourglass size={24} /></span>
                  <strong>Ejemplo de kiteo · Por turnos</strong>
                  <small>El mismo ejemplo 20v20 en WEGO: cada turno resuelve 2,0 s y los escuadrones cambian de estado según sus cooldowns.</small>
                </button>
              </div>
            </>
          )}
          {onChooseBoss && (
            <>
              <h3 className="example-battle-title squad-example-title">Ejemplos contra jefes</h3>
              <p className="muted">Los jefes usan sus habilidades y fases reales; estos ejemplos aplican una <strong>escala de ejemplo</strong> indicada en cada tarjeta para que sean asequibles con el equipo recomendado y el autopiloto activo. Para la dificultad estándar, inicia cualquier 1/5/10/20 vs Jefe desde la sala.</p>
              <div className="tutorial-choice-grid">
                {BOSS_EXAMPLES.map((ex) => (
                  <button key={ex.id} type="button" className="tutorial-choice boss-example-choice" onClick={() => onChooseBoss(ex.id)} title={ex.description}>
                    <span className="choice-icon"><Crosshair size={24} /></span>
                    <strong>{ex.label}</strong>
                    <small>{ex.subtitle}</small>
                    <small>{ex.description}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
        </footer>
      </div>
    </div>
  );
}

function DataInfoModal({ onClose }: { onClose: () => void }) {
  const { meta, counts, support, rules } = dataset;
  const levels: Array<['full' | 'adapted' | 'limited' | 'unsupported', string, string]> = [
    ['full', 'Fiel', 'El intérprete ejecuta la mecánica principal con los datos del cliente.'],
    ['adapted', 'Adaptado', 'La mecánica principal funciona; alguna parte compleja (combos, eventos activos, condiciones) se aproxima.'],
    ['limited', 'Limitado', 'Solo parte de la habilidad está implementada.'],
    ['unsupported', 'No soportado', 'No se permite seleccionar la habilidad.'],
  ];
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal info-modal">
        <header className="modal-header">
          <div>
            <h2>Datos, fidelidad y límites</h2>
            <p>Qué sale del cliente y qué es una aproximación consciente del simulador.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="info-body">
          <section>
            <h3>Fuente de datos</h3>
            <p>Repositorio <code>{meta.source.repository}</code>, commit <code>{meta.source.commit}</code> del {meta.source.commitDate?.slice(0, 10) ?? 's/f'}.</p>
            <p className="muted">Se descargan <code>items.json</code>, <code>spells.json</code>, <code>localization.json</code> y <code>gamedata.json</code>; el compilador resuelve las referencias de <code>craftingspelllist</code> y genera el dataset local. Ejecuta <code>npm run data:update</code> para actualizar.</p>
            <div className="data-counts">
              {Object.entries(counts).map(([k, v]) => <span key={k}><strong>{v}</strong> {k}</span>)}
            </div>
          </section>
          <section>
            <h3>Builds comunitarias</h3>
            <p>La sala (botón «Plantillas Muspelmheim» de cada equipo) y el editor (botón «Comunidad») incluyen 266 builds de 19 composiciones de <a className="inline-link" href="https://xescugc.github.io/albion-builds/" target="_blank" rel="noreferrer">Albion Builds · Muspelmheim</a>, adaptadas a T7.0 y validadas contra el dataset. Desde la sala puedes cargar una composición completa en el equipo o una build en una ranura concreta. Las sustituciones de objetos/habilidades se indican en la propia biblioteca comunitaria. Fuente y créditos originales en su página y repositorio.</p>
          </section>
          <section>
            <h3>Cobertura del intérprete</h3>
            <p>El dataset contiene {counts.spells} hechizos alcanzables. Recuento de evaluación estática:</p>
            <div className="coverage-list">
              {levels.map(([k, label, desc]) => <div key={k}><SupportBadge level={k} /> <span>{support.spells[k]} hechizos · {desc}</span></div>)}
            </div>
            <p className="muted">Los combos multispell, los eventos activos y pasivos, los enfriamientos reiniciables, el casteo bajo CC, los knockbacks/pulls por distancia, las canalizaciones con movimiento y coste por pulso, los rastros por distancia, las cadenas, los objetivos guardados, las auras, la invisibilidad básica y las 8 formas de cambiaformas se ejecutan en el intérprete. La auditoría actual deja 1656 hechizos fieles, 51 adaptados (30 seleccionables: 25 auras sin salida exacta e invisibilidad sin distinción jugadores/mobs) y 0 limitados; ninguna habilidad seleccionable es «No soportada».</p>
          </section>
          <section>
            <h3>Reglas extraídas y fórmulas</h3>
            <ul className="info-list">
              <li>Daño de habilidad = base × poder de habilidad / 100 × crecimiento^(IP/100); crecimiento 1,0825 (armas a 1 mano) o 1,0918 (resto).</li>
              <li>Armadura / resistencia mágica: daño recibido × 100 / (100 + resistencia).</li>
              <li>CC: base × poder de habilidad / 100 × crecimiento CC^(IP/100) × 0,7; resistencia a CC y repetición decreciente por tipo.</li>
              <li>Resiliencia por foco: tabla de atacantes de <code>gamedata.json</code> ({rules.focusFire.lookbackSeconds}s de ventana, {rules.focusFire.effectDurationSeconds}s de efecto) con penetración de armadura de tela (15%).</li>
              <li>Escalado de AoE: +8% por objetivo adicional hasta +56% (7 objetivos extra).</li>
              <li>La tabla de límites de buffs activos se importa de <code>ActiveBuffScaling</code>; algunas mecánicas de «una sola copia» se aproximan.</li>
              <li>Combos: se abre la ventana del nodo <code>multispell</code> y se encadena el siguiente hechizo; los auto-lanzamientos se activan al agotarse la ventana y los seguimientos repetibles tienen un intervalo mínimo de 0,5 s.</li>
              <li>Cambiaformas: las estadísticas de forma son las de <code>transformations.json</code> (valores <code>*scaled</code>) y la salud/energía conservan su proporción al transformar y revertir.</li>
              <li>Jefes PvE: sus habilidades proceden de la IA de <code>mobs.json</code>; el HP y el daño se escalan por tamaño de equipo (1/5/10/20) y la IA del jefe elige objetivos y habilidades por rango y enfriamiento.</li>
            </ul>
          </section>
          <section>
            <h3>Límites conocidos</h3>
            <ul className="info-list">
              <li>Sin monturas, monturas de batalla, objetos de recolección, capas de facción irrelevantes, pociones de reinicio de mobs ni comida de recolección.</li>
              <li>Jefes PvE con <strong>fases por umbral de vida</strong> (70 % y 35 %): refuerzan daño/poder de habilidad, aceleran enfriamientos y velocidad, añaden un escudo y encadenan antes sus telegraphs; el dataset no incluye mobs esbirros invocables, así que las fases no generan unidades adicionales.</li>
              <li>El <strong>autopiloto táctico</strong> (perfiles por rol, personalizados y reglas avanzadas) es una capa de automatización propia del simulador: usa solo información visible, es determinista y no replica la IA interna del cliente.</li>
              <li>Los multiplicadores de curación y «healing sickness» siguen la regla de dos sanadores en 10 s, pero no el resto de penalizaciones de zonas.</li>
              <li>La resiliencia por foco cuenta atacantes distintos en los últimos 10 s; el tipo de atacante se aproxima por el tipo de arma (melee/ranged).</li>
              <li>Las habilidades con invocaciones, cadenas complejas o teletransportes condicionales pueden figurar como «Adaptado»; las no soportadas no se pueden equipar.</li>
              <li>Usa este simulador para comparar composiciones y mecánicas; no sustituye la práctica en el cliente real.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
