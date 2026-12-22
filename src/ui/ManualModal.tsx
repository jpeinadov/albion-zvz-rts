import { useState } from 'react';
import type { ReactNode } from 'react';
import { BookOpen, Bot, CircleHelp, Compass, Crown, Film, Globe, GraduationCap, Hammer, Hourglass, MousePointer2, Scale, Sparkles, Swords, X } from 'lucide-react';

type TabId = 'inicio' | 'controles' | 'builds' | 'auto' | 'turnos' | 'online' | 'pve' | 'avanzado' | 'tutorial' | 'ayuda';

const TABS: Array<{ id: TabId; title: string; icon: ReactNode }> = [
  { id: 'inicio', title: 'Primeros pasos', icon: <Compass size={17} /> },
  { id: 'controles', title: 'Controles', icon: <MousePointer2 size={17} /> },
  { id: 'builds', title: 'Equipos y builds', icon: <Hammer size={17} /> },
  { id: 'auto', title: 'Autopiloto', icon: <Bot size={17} /> },
  { id: 'turnos', title: 'Por turnos', icon: <Hourglass size={17} /> },
  { id: 'online', title: 'PvP online', icon: <Globe size={17} /> },
  { id: 'pve', title: 'Jefes PvE', icon: <Crown size={17} /> },
  { id: 'avanzado', title: 'Combos y formas', icon: <Sparkles size={17} /> },
  { id: 'tutorial', title: 'Batalla de ejemplo', icon: <GraduationCap size={17} /> },
  { id: 'ayuda', title: 'Ayuda rápida', icon: <CircleHelp size={17} /> },
];

export function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function ManualModal({ onClose, initialTab = 'inicio' }: { onClose: () => void; initialTab?: TabId }) {
  const [tab, setTab] = useState<TabId>(initialTab);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Manual de instrucciones">
      <div className="modal manual-modal">
        <header className="modal-header">
          <div>
            <h2><BookOpen size={22} /> Manual de instrucciones</h2>
            <p>Todo lo necesario para preparar una composición, dirigir una batalla en tiempo real o por turnos, enfrentarte a los jefes de Albion o jugar contra otro jugador.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="manual-body">
          <nav className="manual-nav" aria-label="Secciones del manual">
            {TABS.map((t) => (
              <button key={t.id} type="button" className={'manual-tab' + (tab === t.id ? ' active' : '')} onClick={() => setTab(t.id)}>
                {t.icon}{t.title}
              </button>
            ))}
          </nav>
          <section className="manual-content">
            {tab === 'inicio' && <Inicio />}
            {tab === 'controles' && <Controles />}
            {tab === 'builds' && <Builds />}
            {tab === 'auto' && <Autopiloto />}
            {tab === 'turnos' && <Turnos />}
            {tab === 'online' && <Online />}
            {tab === 'pve' && <Pve />}
            {tab === 'avanzado' && <Avanzado />}
            {tab === 'tutorial' && <Tutorial />}
            {tab === 'ayuda' && <Ayuda />}
          </section>
        </div>
        <footer className="modal-footer">
          <span className="muted small">También disponible en <code>docs/MANUAL.md</code> dentro del proyecto.</span>
          <button type="button" className="btn primary" onClick={onClose}>Cerrar manual</button>
        </footer>
      </div>
    </div>
  );
}

function Inicio() {
  return (
    <article>
      <h3>¿Qué es Albion ZvZ RTS?</h3>
      <p>Es un simulador táctico de batallas ZvZ de Albion Online. Cada unidad es un jugador con una build T7 real (arma, offhand, casco, pecho, botas, capa, poción y comida) y las habilidades se ejecutan con los datos y reglas del cliente.</p>
      <p>El objetivo es <strong>probar composiciones</strong>: puedes editar los dos equipos, comparar sustituciones (por ejemplo, un sanador sagrado frente a uno de naturaleza) y ver cómo se comporta la pelea antes de llevarla al juego.</p>
      <h3>Antes de empezar</h3>
      <ol className="manual-ol">
        <li><strong>Elige cómo quieres aprender:</strong> pulsa «Batalla de ejemplo» en la portada para jugar un tutorial guiado contra una IA fácil, o «Preparar batalla contra la IA» para configurar tu propio duelo.</li>
        <li><strong>Lee el manual:</strong> puedes volver a abrirlo desde la portada, desde la pausa de una batalla o desde el pie de la guía del tutorial.</li>
        <li><strong>Prepara el equipo:</strong> en la sala de preparación elige formato PvP (5v5, 10v10, 20v20) o un encuentro PvE (1vBoss, 5vBoss, 10vBoss, 20vBoss), escenario, ritmo (tiempo real o por turnos) y edita las builds con «Editar build». Puedes guardar y recuperar equipos y builds en la biblioteca local.</li>
        <li><strong>Inicia la batalla.</strong> En modo local juegas con el equipo Azul; la IA controla el Rojo (o al jefe y sus habilidades). Para jugar contra otra persona usa «Duelo PvP online».</li>
      </ol>
      <div className="manual-callout">
        <strong>Atajo para aprender:</strong> usa la guía interactiva de la batalla de ejemplo. Cada paso (seleccionar, moverse, atacar, usar Q, usar E, beber poción y ganar) se marca automáticamente cuando lo haces.
      </div>
      <h3>Novedades de esta versión</h3>
      <ul className="manual-ul">
        <li><strong>8 jefes reales de Albion</strong> (T8, dangerstate elite) en 1vBoss, 5vBoss, 10vBoss y 20vBoss, con sus habilidades extraídas de <code>mobs.json</code>.</li>
        <li><strong>Combos (multispell) y eventos activos</strong>: habilidades de dos o más pulsaciones, auto-lanzamiento y escuchas de ataque/daño/retirada de hechizo.</li>
        <li><strong>Habilidades especiales</strong>: Resurrección, Triple patada, Furia del Cielo y Enlace de almas.</li>
        <li><strong>Cambiaformas</strong>: los 8 bastones T7 se transforman en su forma (pantera, ent, oso, hombre lobo, etc.) con estadísticas y habilidades propias.</li>
        <li><strong>Calidad de vida</strong>: biblioteca de equipos/builds, plantillas comunitarias de Albion Builds · Muspelmheim (19 composiciones y 266 builds adaptadas a T7) cargables directamente en la sala o desde el editor, códigos de build compartibles, comparador A/B estadístico (medias ± desviación, DPS/HPS/DTPS, supervivencia, uso de habilidades, significancia aproximada e informe CSV/JSON), replays y exportación, grupos de control y confirmación visual de órdenes.</li>
        <li><strong>Análisis de batalla</strong>: línea de tiempo con curvas de salud, daño, curación y objetivo sincronizadas con el replay, marcadores clicables de bajas/habilidades/fases de jefe, deslizador para saltar a cualquier instante, mapa de calor de daño recibido, bajas y recorridos por unidad superpuesto en el campo y en el minimapa, y exportación de captura PNG e informe JSON.</li>
        <li><strong>Contenido</strong>: dos mapas nuevos (Garganta de Cristal y Calzada de Ceniza) y modos de objetivo <strong>Captura de puntos</strong> (zonas que se capturan y puntúan) y <strong>Reliquia</strong> (recoger, llevar a la base y entregar) además de la eliminación clásica; las fases de jefe (70 % y 35 % de vida) refuerzan al jefe y encadenan antes sus telegraphs.</li>
        <li><strong>Iconos</strong>: objetos desde la API oficial de render de Albion y habilidades desde la API oficial de hechizos con respaldo en All Things Albion e icono del objeto.</li>
        <li><strong>Batalla</strong>: efectos y gráficos procedurales, cámara 2.5D con desplazamiento libre, zoom 45 %–350 %, flechas, doble clic para centrar y minimapa clicable; panel lateral con pestañas Resumen/Unidades/Registro, filtros, orden y métricas de DPS, HPS, DTPS, overheal y escudos absorbidos.</li>
        <li><strong>Movimiento táctico y audio</strong>: pathfinding A* rodeando obstáculos, formación en bloque, cola de órdenes con Mayús, posturas y prioridades de objetivo con foco marcado, y sonido procedural WebAudio con silencio y volumen.</li>
        <li><strong>Autopiloto táctico programable</strong>: activado por defecto en todas las unidades (excepto el tutorial, que empieza en Manual para que la guía tenga sentido) con perfiles por rol y perfiles personalizados con reglas avanzadas por vida, energía, tiempo o enemigos. Puedes cambiar cualquier unidad entre Auto y Manual en la sala o en mitad de la batalla, cambiar su perfil en caliente, guardar perfiles con los equipos y usar el autopiloto en local, turnos, PvP online, replays y comparador A/B.</li>
      </ul>
      <h3>Requisitos</h3>
      <p>Navegador moderno de escritorio con teclado y ratón. Para el modo online hacen falta dos navegadores o pestañas y el servidor de salas arrancado (<code>npm run dev:full</code> o <code>npm start</code>).</p>
    </article>
  );
}

function Controles() {
  const rows: Array<[ReactNode, string]> = [
    ['Clic izquierdo en unidad propia', 'Seleccionar esa unidad. Mayús + clic añade o quita de la selección.'],
    ['Arrastrar con clic izquierdo', 'Caja de selección: selecciona todas tus unidades vivas dentro del rectángulo.'],
    ['Clic izquierdo en vacío', 'Deselecciona todo (salvo que estés apuntando una habilidad).'],
    ['Clic derecho en el suelo', 'Mover a las unidades seleccionadas al punto indicado.'],
    ['Clic derecho sobre enemigo', 'Atacar a ese enemigo con las unidades seleccionadas.'],
    ['Clic derecho / Esc durante apuntado', 'Cancela la habilidad o el ataque-movimiento que estés preparando.'],
    [<><Key>A</Key> y clic izquierdo</>, 'Ataque-movimiento: avanzar hacia el punto atacando lo que se cruce.'],
    [<Key>S</Key>, 'Parar: detiene movimiento, ataque y lanzamiento de las unidades seleccionadas.'],
    [<Key>H</Key>, 'Mantener posición: se queda en el sitio y ataca a lo que entre en rango.'],
    [<><Key>Q</Key> <Key>W</Key> <Key>E</Key></>, 'Habilidades del arma. Al pulsar una, si necesita objetivo entra en modo apuntado: clic izquierdo en el objetivo o en el suelo para lanzarla.'],
    [<><Key>R</Key> <Key>D</Key> <Key>F</Key></>, 'Habilidades activas del pecho (R), casco (D) y botas (F).'],
    [<Key>1</Key>, 'Poción. Se consume al usarla (queda) y entra en enfriamiento.'],
    [<Key>Espacio</Key>, 'Pausa / reanudar en tiempo real local.'],
    [<Key>Enter</Key>, 'En modo por turnos: finalizar la planificación y resolver el turno (o esperar al rival en online).'],
    [<>Ctrl/⌘ + <Key>1</Key>…<Key>6</Key></>, 'Guardar las unidades seleccionadas en el grupo de control 1–6 (se muestran como chips en el resumen de selección).'],
    [<>Mayús/Alt + <Key>1</Key>…<Key>6</Key></>, 'Seleccionar las unidades vivas del grupo guardado 1–6.'],
    ['Rueda del ratón sobre el campo', 'Zoom libre de la cámara (45 %–350 %), manteniendo fijo el punto que hay bajo el cursor.'],
    ['Arrastrar con botón derecho o botón central', 'Mover la cámara por cualquier parte del mapa. Un clic derecho sin arrastre sigue emitiendo orden de mover/atacar.'],
    ['Alt + arrastrar', 'Girar la cámara en la vista isométrica (arrastre horizontal continuo).'],
    [<>Flechas <Key>←</Key> <Key>↑</Key> <Key>→</Key> <Key>↓</Key></>, 'Desplazar la cámara por el mapa (10 % del viewport por pulsación).'],
    ['Doble clic en una unidad', 'Centrar la cámara en esa unidad.'],
    ['Minimapa (inferior derecha)', 'Clic o arrastre para centrar la cámara; muestra el mapa, obstáculos, unidades vivas y el polígono visible.'],
    ['Botón Resumen (barra superior)', 'Ocultar o mostrar el panel lateral de resumen de batalla para ampliar el campo.'],
    ['Pestañas del panel lateral', 'Resumen (métricas en vivo), Unidades (roster y órdenes) y Registro (combate). La pestaña activa se recuerda.'],
    ['Cenital / Isométrico (barra superior)', 'Cambiar entre la vista cenital 2D y la vista isométrica 2.5D con volumen vertical. En isométrico aparecen los botones de girar (45°), el ángulo actual y restablecer.'],
    ['Mayús + clic derecho / Mayús + habilidad (tiempo real)', 'Encolar la orden tras la orden actual de la unidad (mover, atacar, atacar-mover o lanzar; máximo 8). S, Mantener o una orden nueva cancelan la cola.'],
    ['Ficha de unidad: Postura / Prioridad', 'Postura Agresiva (persigue y ataca enemigos cercanos), Defensiva (solo responde si se acercan) o Mantener (no persigue); prioridad Más cercano, Menos salud, Sanador o Jefe/héroe.'],
    ['Botón de sonido y volumen (barra superior)', 'Silenciar o activar el audio procedural y regular su volumen; las preferencias se recuerdan entre sesiones.'],
    [<Key>G</Key>, 'Alternar las unidades seleccionadas entre control Auto (autopiloto) y Manual.'],
    ['Ficha de unidad: Control / Perfil', 'Elegir Auto o Manual para las unidades seleccionadas y su perfil de comportamiento (integrado o personalizado). Se puede cambiar en mitad de la batalla; una orden manual pasa automáticamente a Manual.'],
    ['Sala: Perfiles / Escuadrones / Desactivar autopiloto', 'Abrir el editor de perfiles (integrantes, personalizados, duplicar, reglas avanzadas), el editor de escuadrones (nombre, ciclo de kiteo, radio y umbrales) o activar/desactivar el autopiloto de todas las ranuras del equipo. Cada tarjeta tiene además selectores de Escuadrón y Ancla (con unidad seguida, punto o radio).'],
    ['Ficha de unidad: Escuadrón / Ancla', 'Cambiar en caliente el escuadrón o el anclaje «mantenerse cerca de X» de las unidades seleccionadas; la barra superior muestra a la izquierda la vida y estado de los escuadrones azules y a la derecha los rojos (vivos, vida, Cargando/Reagrupando, % listas y % agrupados).'],
    ['Panel Resumen: Línea de tiempo', 'Curvas de salud, daño acumulado, curación y objetivo por equipo, actualizadas en vivo; los marcadores de bajas (☠), habilidades (✦), fases de jefe (♛), objetivo (⚑), cambios de comportamiento (⚙) y de escuadrón (🛡) muestran el evento al pasar el ratón y, en un replay, saltan a ese instante.'],
    ['Panel Resumen: Mapa de calor', 'Botones Ninguno / Daño / Bajas / Recorridos para superponer la capa analítica en el campo (y en el minimapa) y botón Exportar PNG para descargar una captura cenital.'],
    ['Replay: deslizador de repetición', 'Arrastra para reconstruir la partida en ese instante exacto (reaplica las órdenes grabadas hasta ese tick) y continúa desde ahí; pausa con Espacio.'],
    ['Modo de objetivo (HUD esquina superior izquierda)', 'Muestra los puntos o reliquias de cada equipo, el objetivo de victoria, el estado de las zonas de captura (capturada, disputada o progreso) o el estado de la reliquia (centro, en camino, en el suelo o reaparece).'],
    ['Habilidad con COMBO', 'Si una habilidad abre una ventana de combinación (p. ej. Disparo rápido), el botón se ilumina con la etiqueta COMBO y muestra el siguiente hechizo: vuelve a pulsar la misma tecla antes de que caduque la ventana para encadenarlo. Algunas habilidades (p. ej. Tiro de halcón, Furia del Cielo) se autoactivan o se repiten durante la ventana.'],
    ['Objetivo de Resurrección', 'Selecciona la habilidad Resurrección (W del bastón sagrado) y haz clic izquierdo sobre un aliado derribado: los cadáveres con un aro dorado pueden resucitarse durante 10 s.'],
    ['Enlace de almas', 'Pulsa E sobre un primer objetivo (aliado o enemigo) y vuelve a pulsar E dentro de la ventana para elegir el segundo: ambos quedan conectados por un haz azul durante 5 s.'],
    ['Panel derecho «Tu equipo»', 'Clic en una tarjeta para seleccionar esa unidad; también sirve para elegir el objetivo primario del panel de habilidades.'],
  ];
  return (
    <article>
      <h3>Controles de batalla</h3>
      <p>Las órdenes se aplican a todas las unidades seleccionadas. Las que no tengan la habilidad, estén en enfriamiento, sin energía o no puedan actuar simplemente la ignoran. Pasar el ratón por una habilidad de la barra inferior muestra su tooltip con enfriamiento, energía, alcance, lanzamiento y vista previa.</p>
      <div className="manual-table-wrap">
        <table className="manual-table">
          <tbody>
            {rows.map(([a, b], i) => <tr key={i}><th>{a}</th><td>{b}</td></tr>)}
          </tbody>
        </table>
      </div>
      <h3>Leer la pantalla de batalla</h3>
      <ul className="manual-ul">
        <li><strong>Barra superior:</strong> unidades vivas, salud total de cada equipo, tiempo de combate, pausa/velocidad en tiempo real local, botón de finalizar turno en modo por turnos y estado de la fase.</li>
        <li><strong>Campo de batalla:</strong> fichas circulares con el retrato de tu arma; anillo azul = tu equipo, rojo = rival. Al pasar el ratón sobre una unidad verás su tarjeta con salud, energía, resistencias, velocidad y estados. La barra superior de cada unidad es salud; la azul fina es energía (al pasar el ratón o seleccionar). Un arco dorado es barra de lanzamiento/canalización. Los puntos indican estados: amarillo = aturdimiento/y azul = escudo u otros.</li>
        <li><strong>Cámara 2.5D:</strong> el selector Cenital / Isométrico de la barra superior cambia entre la vista 2D clásica y una vista inclinada con volumen vertical y orden por profundidad. En isométrico puedes girar la cámara 45° con los botones (o Alt+arrastrar), moverla libremente por el mapa arrastrando con el botón derecho o central, con las flechas del teclado o con el minimapa, y hacer zoom libre (45 %–350 %) con la rueda del ratón o los botones de zoom. Un doble clic en una unidad centra la cámara en ella. Las áreas de suelo, zonas de aviso, líneas de rango, enlaces y clics se proyectan sobre el terreno; las unidades se siguen seleccionando por su ficha en pantalla.</li>
        <li><strong>Resumen de batalla (panel lateral con pestañas):</strong> el panel derecho se divide en <strong>Resumen</strong>, <strong>Unidades</strong> y <strong>Registro</strong>. En Resumen se muestra por equipo y por jugador el daño, DPS (daño por segundo de combate), curación eficaz, HPS, <strong>overheal</strong> (curación desperdiciada), escudos absorbidos, daño recibido, DTPS, bajas y CC aplicado, con barras comparativas. Puedes filtrar por Ambos / Mi equipo / Rival y ordenar por daño, DPS, curación, recibido o nombre. Haz clic en un jugador para desplegar su desglose por habilidad con icono, daño, curación, escudos absorbidos, overheal, lanzamientos e impactos. El botón «Resumen» de la barra superior oculta o vuelve a mostrar todo el panel lateral.</li>
        <li><strong>Panel «Tu equipo» / «Equipo rival»:</strong> lista de unidades con salud y daño acumulado. Las tarjetas atenuadas están eliminadas.</li>
        <li><strong>Panel inferior izquierdo:</strong> ficha de la unidad activa (salud, energía, armadura, resistencia mágica, resistencia a CC, velocidad y estados activos).</li>
        <li><strong>Barra de habilidades:</strong> Q W E del arma, R pecho, D casco, F botas, 1 poción. El número grande es el enfriamiento restante; el coste en energía aparece arriba a la derecha. Un punto de color indica el nivel de fidelidad de la habilidad. Cuando una habilidad tiene una combinación activa aparece la etiqueta dorada <strong>COMBO</strong> y su icono cambia al del siguiente hechizo. Una pequeña etiqueta superior indica el tipo de objetivo: <strong>SUELO</strong> (se apunta al terreno y afecta en área), <strong>ENEM.</strong> (objetivo enemigo), <strong>ALIADO</strong>, <strong>PROPIA</strong>, <strong>CUALQ.</strong> (cualquier unidad) o <strong>DERRIB.</strong> (aliado derribado).</li>
        <li><strong>Habilidades de SUELO vs de OBJETIVO:</strong> las de suelo (SUELO) se lanzan con clic izquierdo sobre un punto del terreno: la vista previa muestra un círculo de área en ese punto o un cono/línea desde tu unidad hacia el cursor, y afectan a todos los enemigos dentro de esa zona. Las de objetivo (ENEM./ALIADO/CUALQ./DERRIB.) requieren hacer clic sobre una unidad válida: la vista previa marca con un aro y esquinas a la unidad objetivo (gris si está fuera de rango) y, si el hechizo tiene área alrededor del objetivo, dibuja también ese radio; si haces clic en el suelo no se lanza. El tooltip muestra el tipo exacto (p. ej. «Suelo · área 3 m» u «Objetivo enemigo»).</li>
        <li><strong>Casteo vs canalización:</strong> una habilidad con <strong>tiempo de casteo</strong> muestra una barra amarilla sobre la unidad y se ejecuta al terminar; una <strong>canalización</strong> muestra una barra azul con marcas por cada pulso y aplica sus efectos repetidamente mientras dura. El tooltip indica «Casteo X s», «Canalización · N pulsos cada X s» o ambos. Mientras una unidad castea o canaliza no puede lanzar otra habilidad (botones bloqueados).</li>
        <li><strong>Movimiento e interrupción:</strong> si ordenas mover (o atacar/atacar-mover) a una unidad que está casteando o canalizando, o si es desplazada por un empuje/tirón/arrastre, la habilidad se interrumpe igual en ambos casos y no termina su efecto; un aturdimiento o silencio también la interrumpe. El aviso flotante y el registro indican el motivo.</li>
        <li><strong>Feedback de órdenes:</strong> al confirmar una orden aparece un aviso breve sobre el campo (p. ej. «➜ Mover · 3 unidades») y un aro de confirmación en el destino u objetivo; las líneas discontinuas muestran el destino de las unidades seleccionadas.</li>
        <li><strong>Movimiento y cola:</strong> las órdenes de movimiento en grupo despliegan formación; las rutas rodean obstáculos con pathfinding A*. En tiempo real, con Mayús las órdenes se encolan tras la actual (la siguiente se dibuja en ámbar discontinuo y la ficha muestra «Cola: N»); S, Mantener o una orden normal cancelan la cola.</li>
        <li><strong>Posturas, prioridad y foco:</strong> en la ficha de unidad puedes cambiar Postura (Agresiva/Defensiva/Mantener) y Prioridad (Más cercano/Menos salud/Sanador/Jefe-héroe). El objetivo de las unidades seleccionadas muestra una retícula roja animada con contador ×N si varias lo comparten.</li>
        <li><strong>Sonido:</strong> el botón de altavoz y el deslizador de volumen de la barra superior controlan el audio procedural WebAudio (golpes, hechizos por escuela, curación, escudos, telegráfico, muertes y resultado); no requiere descargas y se recuerda entre sesiones.</li>
        <li><strong>Registro de combate:</strong> bajas y mensajes importantes; pulsa «Mostrar».</li>
        <li><strong>Zonas de aviso (telegráfico):</strong> las habilidades de área de los enemigos marcan su zona de efecto/daño antes de resolverla: un círculo, cono o línea roja con el nombre de la habilidad, un relleno que avanza hacia el impacto y un aro interior que se encoge. El daño/efecto solo se aplica al impactar y únicamente a las unidades que sigan dentro de la zona, así que tienes tiempo de reaccionar moviendo a tus unidades fuera (o detrás del jefe, en conos y líneas). El tiempo mínimo de aviso es 1,0 s (y nunca menor que el `hitdelay` del hechizo); en PvE se marcan las habilidades del equipo enemigo y en PvP las de ambos jugadores.</li>
      </ul>
      <div className="manual-callout">
        <strong>Una acción por turno:</strong> en el modo por turnos cada unidad solo puede tener una orden por turno (mover, atacar, atacar-mover o una habilidad) y solo puede lanzar una habilidad durante la ventana de resolución; además, ninguna unidad puede lanzar dos habilidades en el mismo tick en ningún ritmo.
      </div>
      <div className="manual-callout">
        <strong>Tiempos de habilidad:</strong> el enfriamiento es el <code>@recastdelay</code> del cliente (0 = sin enfriamiento, p. ej. Flecha ígnea), empieza al activar la habilidad y se reduce con CDR = base × (1 − CDR). La duración de canalización es <code>initial + (pulsos − 1) × intervalo</code> (Rayo de hielo = 2,7 s; Lluvia de flechas = 1,5 s; Temblor sísmico = 1,6 s), con el primer pulso inmediato si <code>initial = 0</code> y el último al terminar. El tooltip y el editor muestran estos valores; los combos indican ventana y enfriamiento si caduca.
      </div>
    </article>
  );
}

function Builds() {
  return (
    <article>
      <h3>Qué lleva cada unidad</h3>
      <ul className="manual-ul">
        <li><strong>Arma:</strong> define daño de autoataque, velocidad, alcance y las habilidades Q/W/E y pasivas disponibles. Las armas a dos manos bloquean la mano secundaria.</li>
        <li><strong>Mano secundaria:</strong> solo con armas de una mano. Aporta estadísticas y, en algunos casos, energía, resistencia a CC o salud.</li>
        <li><strong>Cabeza, pecho y botas:</strong> se eligen de forma independiente; no es obligatorio llevar el mismo tipo de armadura en las tres. El pecho es el que aporta armadura, resistencia mágica y resistencia a CC; cabeza, pecho y botas aportan salud y energía.</li>
        <li><strong>Capa:</strong> su pasiva se aplica automáticamente.</li>
        <li><strong>Poción:</strong> se usa con <Key>1</Key>. <strong>Comida:</strong> se consume automáticamente al empezar y dura toda la batalla (su efecto estadístico se aplica desde el inicio).</li>
      </ul>
      <h3>Cómo editar una build</h3>
      <ol className="manual-ol">
        <li>En la sala de preparación pulsa <strong>Editar build</strong> en la tarjeta de la unidad.</li>
        <li>Elige objeto en cada ranura. Al cambiar a un arma a dos manos se descarta la mano secundaria y se recalculan las habilidades.</li>
        <li>Elige Q, W, E y la pasiva del arma, y las activas/pasivas de casco, pecho y botas en las tarjetas de habilidad.</li>
        <li>Revisa la columna derecha: estadísticas T7 calculadas, vista previa del motor y validación.</li>
        <li>Pulsa <strong>Aplicar build</strong>. Si hay cualquier error, el botón permanece desactivado.</li>
      </ol>
      <h3>Validación y fidelidad</h3>
      <ul className="manual-ul">
        <li><strong>Fiel:</strong> la mecánica principal se ejecuta con los datos y fórmulas del cliente (incluidos combos multispell, eventos activos, resurrección, enlace de almas, Furia del Cielo, Triple patada y cambiaformas).</li>
        <li><strong>Adaptado:</strong> la mecánica principal funciona, pero alguna parte compleja (canalizaciones ligadas a movimiento, auras, cadenas/condiciones de equipo poco frecuentes) se aproxima.</li>
        <li><strong>No soportado:</strong> no se permite seleccionarla. La validación impide aplicar una build con habilidades no soportadas o de otra ranura.</li>
      </ul>
      <div className="manual-callout">
        <strong>Datos:</strong> todo sale de los volcados de <code>ao-data/ao-bin-dumps</code> fijados en <code>data/lock.json</code>. Para actualizar tras un parche del juego: <code>npm run data:update</code> y después <code>npm run validate</code>.
      </div>
      <h3>Plantillas y composiciones</h3>
      <p>El botón «Cargar plantilla ZvZ» rellena el equipo con una composición equilibrada de tanques, sanadores, DPS a distancia, soporte y cuerpo a cuerpo y muestra un aviso de confirmación (si el equipo ya era la plantilla inicial, el aviso aclara que se ha recargado). En 10v10 y 20v20 la plantilla repite algunos roles con builds distintas; puedes editar cada ranura por separado. Las plantillas incluyen también builds de cambiaformas (pantera y oso).</p>
      <p>El botón <strong>Plantillas Muspelmheim</strong> de la cabecera de cada equipo abre las plantillas y builds de <a className="inline-link" href="https://xescugc.github.io/albion-builds/" target="_blank" rel="noreferrer">Albion Builds · Muspelmheim</a> (la página de xescugc) directamente en la sala: puedes cargar una de las 19 composiciones completas en el equipo (se recortan a sus ranuras o se completan con la plantilla ZvZ si faltan) o elegir una ranura de destino y cargar una build individual en ella. Todas están adaptadas y validadas para T7.0.</p>
      <p>El botón <strong>Cargar plantilla ZvZ</strong> restablece la plantilla integrada del equipo y el autopiloto queda activado por defecto en todas las ranuras con el perfil correspondiente a su rol; pulsa <strong>Perfiles</strong> para editar los perfiles de comportamiento y la pestaña <strong>Autopiloto</strong> de este manual para el detalle completo.</p>
      <h3>Biblioteca local: guardar y cargar</h3>
      <ul className="manual-ul">
        <li><strong>Equipos:</strong> en la sala de preparación pulsa «Guardar equipo» para guardar la composición de un lado con un nombre. «Equipos guardados» lista tus equipos y permite cargarlos en el lado activo (se recortan o completan si el formato tiene otro número de ranuras).</li>
        <li><strong>Builds:</strong> en el editor pulsa «Guardar build» (solo si la validación no tiene errores) y «Cargar build» para reutilizarla en cualquier unidad.</li>
        <li><strong>Comunidad:</strong> el botón «Plantillas Muspelmheim» de la sala y el botón «Comunidad» del editor abren las 266 builds de 19 composiciones de <a className="inline-link" href="https://xescugc.github.io/albion-builds/" target="_blank" rel="noreferrer">Albion Builds · Muspelmheim</a> adaptadas a T7.0, con buscador y filtros por composición, contenido y rol. En la sala hay un selector de composición completa y otro de ranura de destino para aplicar una build concreta sin pasar por el editor. El desplegable «Adaptada a T7.0» indica qué objetos o habilidades se sustituyeron; la fuente queda fijada por commit en el repositorio.</li>
        <li><strong>Código de build:</strong> el botón «Código» del editor exporta la build actual como texto corto <code>AZR1.…</code> para copiar y compartir, y permite pegar un código para cargarlo con validación T7.</li>
        <li>Todo lo guardado en la biblioteca local vive en el <code>localStorage</code> del navegador y se revalida contra el dataset T7 al cargar; si un objeto o habilidad dejara de ser válido tras actualizar datos, se rechaza.</li>
      </ul>
      <h3>Comparador A/B</h3>
      <p>En la sala de preparación (modos PvP) pulsa «Comparar A/B»: se enfrentan tus equipos Azul (A) y Rojo (B) controlados por la IA en 3, 5, 10 o 20 semillas deterministas, respetando el objetivo elegido, y se muestran victorias, medias ± desviación, DPS/HPS/DTPS, supervivencia, lanzamientos, significancia aproximada y exportación CSV/JSON. Los equipos no se modifican.</p>
    </article>
  );
}

function Autopiloto() {
  return (
    <article>
      <h3>Autopiloto táctico por unidad</h3>
      <p>Por defecto <strong>todas las unidades juegan en modo Auto</strong> con un perfil según su rol: tanque, sanador, DPS a distancia, DPS cuerpo a cuerpo o soporte. El autopiloto emite exactamente las mismas órdenes que un jugador (mover, atacar, atacar-mover, lanzar habilidades, mantener, postura y prioridad) usando solo información visible del mundo: es determinista, no hace trampas y queda grabado en replays, turnos y PvP online. La <strong>Batalla de ejemplo</strong> es la excepción: empieza en Manual para que la guía interactiva tenga sentido.</p>
      <h3>Elegir Auto o Manual</h3>
      <ul className="manual-ul">
        <li><strong>En la sala</strong>: cada tarjeta de unidad tiene un botón <strong>Auto / Manual</strong> y un selector de perfil. El botón <strong>Desactivar autopiloto</strong> (o Activar autopiloto) cambia todas las ranuras del equipo a la vez.</li>
        <li><strong>En batalla</strong>: en la ficha de unidad usa <strong>Control</strong> (Auto/Manual) y <strong>Perfil</strong>; se aplica a todas las unidades seleccionadas. El atajo <Key>G</Key> alterna la selección entre Manual y Auto. El roster, la tarjeta al pasar el ratón y la ficha muestran AUTO/MAN.</li>
        <li><strong>Intervención manual</strong>: si una unidad está en Auto y le das una orden manual (mover, atacar, atacar-mover, habilidad, parar, mantener, postura o prioridad), pasa automáticamente a Manual para que el autopiloto no sobrescriba tu orden; el aviso indica «Control manual». Vuelve a Auto con el selector o <Key>G</Key>.</li>
      </ul>
      <h3>Perfiles integrados</h3>
      <p>Se crean a partir del arma y la armadura de la unidad y se pueden cambiar por ranura:</p>
      <ul className="manual-ul">
        <li><strong>Tanque</strong>: vanguardia, prioriza sanadores enemigos, usa áreas si hay varios enemigos y aguanta con escudos/defensivas.</li>
        <li><strong>Sanador</strong>: retaguardia, cura al aliado más débil o crítico, usa áreas y se retira si le atacan.</li>
        <li><strong>DPS a distancia</strong>: retaguardia, enfoca objetivos con menos salud y retrocede (kitea) si un enemigo se acerca demasiado.</li>
        <li><strong>DPS cuerpo a cuerpo</strong>: vanguardia agresiva, persigue objetivos prioritarios y encadena dash/CC.</li>
        <li><strong>Soporte</strong>: escolta al grupo/sanadores, aplica buffs, escudos y control con áreas.</li>
      </ul>
      <h3>Perfiles personalizados y reglas avanzadas</h3>
      <p>En la sala pulsa <strong>Perfiles</strong> para abrir el editor. Puedes seleccionar un perfil integrado (solo lectura) y <strong>Duplicarlo como personalizado</strong>, o crear uno nuevo con <strong>Nuevo</strong>. En un perfil personalizado configuras:</p>
      <ul className="manual-ul">
        <li><strong>Datos básicos</strong>: nombre, rol base, postura, prioridad de objetivo, posicionamiento (delante, detrás, mantener o escoltar), umbrales de poción, retirada, curación/curación crítica, mínimo de enemigos para AoE, porcentaje de kiteo, uso de habilidades, esquiva de telegraphs y qué ranuras (Q/W/E/D/R/F/1) puede usar.</li>
        <li><strong>Reglas avanzadas</strong>: cada regla tiene una condición (vida propia, energía propia, vida del aliado más herido, tiempo de combate, enemigos en rango, aliados en rango, porcentaje de aliados/enemigos vivos, % de habilidades clave listas propias, % de habilidades clave listas del escuadrón o distancia al ancla) con operador y valor, y una o varias acciones que sobrescriben postura, prioridad, posicionamiento, uso de habilidades, esquiva, umbrales o AoE. Se evalúan en orden sobre el perfil base; solo las reglas activas que se cumplen se aplican. Ejemplos: «si mi vida &lt; 35 % → postura Mantener y retirada al 60 %», «si tiempo ≥ 30 s → prioridad Sanador», «si enemigos en rango 6 m ≥ 3 → mínimo AoE 3», «si habilidades clave del escuadrón listas &lt; 50 % → kiteo 70 %».</li>
        <li>Los perfiles personalizados se guardan en este navegador y viajan con los equipos guardados y los replays; el perfil también se incluye como instantánea en las órdenes de cambio de comportamiento para que replays y online sean deterministas aunque el perfil se edite o elimine después.</li>
      </ul>
      <h3>Escuadrones, ancla y ciclo de kiteo por cooldowns</h3>
      <ul className="manual-ul">
        <li><strong>Escuadrones</strong>: cada ranura pertenece a un escuadrón 1–4 con su propio centro, líder, % de habilidades clave listas y foco. En 20v20 puedes formar dos grupos de kiteo independientes (ranuras 1–10 y 11–20) y hacer que uno presione mientras el otro recupera enfriamientos.</li>
        <li><strong>Ancla «mantenerse cerca de X»</strong>: cada ranura elige sin ancla, centro del escuadrón, seguir a una unidad concreta o punto fijo del mapa, con un radio en metros. Fuera del radio el autopiloto prioriza volver; si la unidad ancla muere se usa el siguiente tanque o sanador del escuadrón y luego su centro. Se cambia en la sala (tarjeta de ranura) o en caliente en la ficha de batalla.</li>
        <li><strong>Ciclo de kiteo</strong>: en la sala pulsa <strong>Escuadrones</strong> para configurar nombre, umbral de retirada (% de habilidades clave listas), umbral de carga, % agrupado mínimo, radio de reagrupamiento, tiempo máximo reagrupando y habilidades clave (Q/W/E/D/R/F/1). Al bajar del umbral todo el escuadrón da unos pasos atrás hacia un punto fijo cercano y espera sin lanzar habilidades; al recuperar cooldowns y agruparse vuelve a cargar a la vez. La barra superior muestra la vida y el estado de los escuadrones azules a la izquierda y de los rojos a la derecha; las transiciones también aparecen en la línea de tiempo (🛡).</li>
        <li>Escuadrones, anclas y ciclos se guardan con el equipo, la biblioteca local, los replays y las salas online. El ejemplo 20v20 «Kiteo en escuadrones» de la portada lo enseña en acción con una guía interactiva.</li>
      </ul>
      <h3>Comportamiento en cada modo</h3>
      <ul className="manual-ul">
        <li><strong>Tiempo real local</strong>: tu equipo usa el autopiloto para las unidades Auto y el rival también (salvo el tutorial y los jefes, que usan su IA propia). Pausa, velocidad 2× e intervención manual siguen disponibles: puedes dejar que jueguen solas y tomar el control de una o varias cuando quieras.</li>
        <li><strong>Por turnos</strong>: al finalizar el turno, las unidades Auto reciben una acción planificada según su perfil (sin consumir la acción de las unidades con una orden manual preparada); las manuales respetan lo que hayas preparado. Las órdenes de comportamiento no consumen la acción del turno.</li>
        <li><strong>PvP online</strong>: cada cliente ejecuta el autopiloto de su propio lado y envía sus órdenes en la trama lockstep (tiempo real) o en el plan de turno; el rival recibe exactamente las mismas órdenes y los cambios de perfil/modo viajan como comandos.</li>
        <li><strong>Replays</strong>: se guardan los comportamientos iniciales y todos los comandos de comportamiento; la reproducción no ejecuta autopiloto nuevo, solo reaplica las órdenes grabadas, por lo que el resultado es idéntico.</li>
        <li><strong>Comparador A/B y simulaciones</strong>: el comparador usa el autopiloto táctico con los perfiles y modos Auto/Manual de ambos equipos; iniciar una batalla local con todo en Auto equivale a una simulación con intervención opcional.</li>
      </ul>
      <div className="manual-callout">
        <strong>Consejo:</strong> para simular rápido, deja todo en Auto y usa pausa/2×; para probar una composición concreta, cambia el perfil de una unidad (por ejemplo, un tanque con regla de retirada al 40 % o un sanador con prioridad Sanador enemigo) y guarda el equipo: los perfiles se cargan con él. Guía ampliada con recetas paso a paso y perfiles de ejemplo en <code>docs/AUTOPILOT.md</code> y <code>docs/examples/autopilot-profiles.json</code>.
      </div>
    </article>
  );
}

function Turnos() {
  return (
    <article>
      <h3>Modo por turnos (WEGO)</h3>
      <p>Es una modalidad táctica donde ambos equipos preparan sus órdenes en paralelo y las ejecutan a la vez. No hay reloj en tiempo real durante la planificación: puedes pensar con calma.</p>
      <h3>El ciclo de un turno</h3>
      <ol className="manual-ol">
        <li><strong>Planificación (una acción por unidad y turno):</strong> el mundo está congelado. Cada unidad tiene un <strong>rango de movimiento por turno = velocidad efectiva × 2,0 s</strong>, dibujado como un aro azul alrededor de las unidades seleccionadas. Haz clic derecho para preparar movimiento o ataque dentro de ese rango (el destino se recorta al límite) o pulsa una habilidad para prepararla. Cada unidad solo puede tener <strong>una orden por turno</strong>: mover, atacar, atacar-mover o lanzar una habilidad. Cualquier orden nueva sustituye por completo a la anterior (también una habilidad ya preparada); no se pueden encadenar dos habilidades ni combinar movimiento y lanzamiento en el mismo turno. Pulsa <Key>S</Key> para retirar la orden de las unidades seleccionadas.</li>
        <li><strong>Finalizar turno:</strong> pulsa el botón <strong>Finalizar turno ▶</strong> (o <Key>Enter</Key>). La IA también planifica una única acción por unidad y a continuación se aplican las órdenes de ambos bandos.</li>
        <li><strong>Resolución (2,0 s):</strong> se simulan 40 ticks de 0,05 s con todos los equipos activos: las unidades se mueven, autoataquean, completan lanzamientos, canalizan hechizos, aplican CC, DoT, etc. Durante la ventana del turno cada unidad puede ejecutar <strong>como máximo un lanzamiento de habilidad</strong> (el Mundo lo bloquea aunque lleguen órdenes duplicadas). Las órdenes que no se pueden pagar en energía o están en enfriamiento simplemente no se ejecutan.</li>
        <li><strong>Siguiente turno:</strong> cuando termina la resolución se abre otra planificación en la que se ve el resultado. El contador de turno sube y se repite hasta que un equipo sea eliminado o se agote el tiempo de combate acumulado.</li>
      </ol>
      <h3>Qué cambia respecto al tiempo real</h3>
      <div className="manual-table-wrap">
        <table className="manual-table">
          <thead><tr><th>Tiempo real</th><th>Por turnos</th></tr></thead>
          <tbody>
            <tr><td>La simulación avanza continua; los enfriamientos y la energía corren mientras juegas.</td><td>El tiempo solo avanza durante los 2,0 s de resolución. En planificación los enfriamientos y la energía están congelados.</td></tr>
            <tr><td>Los comandos se aplican al instante; una unidad solo puede lanzar una habilidad por tick (no dos a la vez).</td><td>Los comandos se acumulan y se aplican al finalizar el turno; una sola acción por unidad y turno, una sola habilidad por unidad durante la ventana de resolución y como máximo una habilidad por tick; los de la IA se planifican antes de aplicar los tuyos y se resuelven a la vez.</td></tr>
            <tr><td>Pausa con Espacio y velocidad 2× en local.</td><td>Sin pausa ni velocidad 2× en local; cada turno tiene una fase de planificación y otra de resolución.</td></tr>
            <tr><td>La IA reacciona cada ~0,24 s.</td><td>La IA planifica una vez por turno: ataque, movimiento, curación y habilidades según el estado congelado.</td></tr>
          </tbody>
        </table>
      </div>
      <h3>Consejos tácticos</h3>
      <ul className="manual-ul">
        <li>Usa la fase de planificación para colocar tanques delante y rangos detrás; en la resolución las unidades atacarán al objetivo enemigo más cercano o al que les ordenaste.</li>
        <li>El aro azul de cada unidad seleccionada marca su alcance de movimiento del turno. Unidades ralentizadas o con menos velocidad tienen un aro más pequeño y su orden se recorta a ese alcance.</li>
        <li>Elegir una habilidad consume la acción del turno de esa unidad: no podrá moverse ese turno (salvo el movimiento automático de ataque) ni lanzar otra habilidad. Elige bien entre atacar, reposicionarte o usar una habilidad.</li>
        <li>Las habilidades con tiempo de lanzamiento o canalización largo pueden quedar canceladas si la unidad es aturdida, silenciada o desplazada durante la resolución; en turnos no puedes combinar una habilidad con una orden de movimiento en el mismo turno, pero sí preparar una orden de movimiento en un turno posterior para cancelar una canalización que siga activa del turno anterior.</li>
        <li>Los canales de varios ticks, como Lluvia de flechas, siguen resolviéndose durante los 2,0 s y pueden completarse en turnos posteriores si la canalización dura más.</li>
        <li>Los efectos de CC aplicados en un turno descuentan su duración en el turno del bando afectado, igual que los DoT/HoT.</li>
        <li>En online por turnos, cada jugador envía sus órdenes cuando pulsa Finalizar turno; cuando ambos han enviado, los dos clientes aplican y resuelven el turno de forma idéntica. Si el rival ya envió sus órdenes verás «Rival listo» y podrás terminar de preparar las tuyas.</li>
      </ul>
    </article>
  );
}

function Online() {
  return (
    <article>
      <h3>Crear o unirse a una sala</h3>
      <ol className="manual-ol">
        <li>Pulsa <strong>Duelo PvP online</strong> en la portada.</li>
        <li>El anfitrión rellena su nombre, modo, mapa y ritmo (tiempo real o por turnos) y pulsa <strong>Crear sala y entrar</strong>.</li>
        <li>Comparte el código de 4 caracteres. El invitado escribe el código y pulsa <strong>Unirse y entrar</strong>; entra como equipo Rojo.</li>
        <li>Ambos editan su equipo en la sala. Pulsa <strong>Guardar equipo</strong> para enviarlo al servidor; el estado cambia a «Equipo guardado en la sala». Solo entonces se habilita <strong>Listo</strong>.</li>
        <li>Cuando ambos están listos, el servidor reparte una semilla y la batalla empieza en los dos navegadores.</li>
      </ol>
      <h3>Tiempo real online</h3>
      <p>Ambos clientes ejecutan la misma simulación en turnos lockstep de 100 ms. Cada jugador envía sus órdenes del turno; cuando llegan las del rival, ambos aplican primero Azul y después Rojo y avanzan dos ticks de 50 ms. Si la red va justa, el juego se ralentiza ligeramente pero no se desincroniza.</p>
      <h3>Por turnos online</h3>
      <p>El anfitrión elige «Por turnos» al crear la sala. Durante la planificación puedes preparar órdenes con calma; al pulsar <strong>Finalizar turno</strong> se envían al rival (o se envían solas al agotarse la cuenta atrás de 60 s). Cuando ambos han enviado, los dos clientes aplican las mismas órdenes y resuelven 2,0 s de combate. El botón muestra «Esperando al rival…» si ya enviaste y «Resolviendo…» cuando llega su trama.</p>
      <h3>Reglas y fin de partida</h3>
      <ul className="manual-ul">
        <li>No puedes mover ni lanzar habilidades con unidades del rival: el motor filtra siempre por el lado del jugador.</li>
        <li>Gana el equipo que elimine a todas las unidades rivales; si se agota el tiempo (5 minutos de simulación), gana el que tenga más unidades vivas y, en empate, más salud total.</li>
        <li>Si un jugador sale de la sala o cierra la pestaña, el otro recibe un aviso y la partida termina.</li>
        <li>No hay reconexión ni recuperación de estado: si se pierde la conexión, hay que volver a crear la sala.</li>
      </ul>
      <div className="manual-callout">
        <strong>Servidor:</strong> en desarrollo usa <code>npm run dev:full</code> (Vite en :5173 y WebSocket en :8877). En producción, <code>npm run build</code> y <code>npm start</code> sirven la app y el WebSocket en el mismo puerto :8877.
      </div>
      <div className="manual-callout">
        <strong>Demo estática de GitHub Pages:</strong> la versión publicada en Pages no incluye el relay WebSocket, así que el PvP online no está disponible allí (el botón muestra un aviso). Todos los modos locales —vs IA, jefes PvE, tutorial, editor, biblioteca, comparador, replays, pruebas de balance y manual— sí funcionan. Para PvP online descarga un paquete portable (Windows/Linux/macOS) desde las releases o ejecuta <code>npm start</code> en local.
      </div>
    </article>
  );
}

function Pve() {
  return (
    <article>
      <h3>Encuentros contra jefes de Albion</h3>
      <p>Además de los duelos ZvZ, el simulador incluye <strong>8 jefes T8 reales</strong> extraídos de <code>mobs.json</code>: Azaryon el Dragón de Fuego, el Constructor avaloniano, el Capitán caballero avaloniano, el Jefe de guerra, el Caballero de Morgana, el Basilisco de cristal avaloniano, Sir Bedivere (Rey herido de Avalon) y la Archimaga avaloniana. Cada uno tiene su retrato, estadísticas reales y hasta 7 habilidades propias.</p>
      <h3>Cómo iniciar un encuentro</h3>
      <ol className="manual-ol">
        <li>En la sala de preparación elige <strong>1 vs Jefe</strong>, <strong>5 vs Jefe</strong>, <strong>10 vs Jefe</strong> o <strong>20 vs Jefe</strong>. El formato PvP se desactiva solo.</li>
        <li>Elige el jefe en la lista (se muestra su ficha con HP, armadura, resistencias, velocidad, daño y habilidades con enfriamiento).</li>
        <li>Elige mapa y ritmo (tiempo real o por turnos) y edita tu equipo Azul con las ranuras disponibles.</li>
        <li>Pulsa <strong>Iniciar encuentro contra el jefe</strong>. La IA controla al jefe: elige objetivos, agrupa a los jugadores con sus habilidades de área y mantiene su autoataque si lo tiene.</li>
      </ol>
      <h3>Escalado de los modos</h3>
      <div className="manual-table-wrap">
        <table className="manual-table">
          <thead><tr><th>Modo</th><th>Unidades tuyas</th><th>HP del jefe</th><th>Daño del jefe</th></tr></thead>
          <tbody>
            <tr><td>1 vs Jefe</td><td>1 (DPS de fuego de plantilla)</td><td>3,5 % del HP base</td><td>36 %</td></tr>
            <tr><td>5 vs Jefe</td><td>5 (plantilla 5v5)</td><td>15 %</td><td>60 %</td></tr>
            <tr><td>10 vs Jefe</td><td>10 (plantilla 10v10)</td><td>32 %</td><td>80 %</td></tr>
            <tr><td>20 vs Jefe</td><td>20 (plantilla 20v20)</td><td>100 % (HP real)</td><td>100 %</td></tr>
          </tbody>
        </table>
      </div>
      <p>Las habilidades del jefe se ejecutan con el intérprete de hechizos del simulador (áreas, golpes, empujones, escudos, estados…), usando el poder de habilidad y el enfriamiento adaptados de su ficha. La resistencia a CC de los jefes reales es muy alta (87 380 o 99 999 en los datos del cliente), por lo que el control de masas apenas les afecta: es fiel al juego.</p>
      <p><strong>Fases de jefe:</strong> cada jefe cambia de fase al cruzar el 70 % (fase 2) y el 35 % (fase 3) de su salud máxima. Cada transición es observable en el registro, el texto flotante y la línea de tiempo: el jefe aumenta su daño y poder de habilidad, acelera sus enfriamientos y velocidad, obtiene un escudo temporal y reduce a la mitad los enfriamientos pendientes; su IA reduce el intervalo de decisión (0,4 s → 0,32 s → 0,24 s) para encadenar antes sus telegraphs. El dataset no incluye esbirros de jefe invocables, así que las fases no crean unidades adicionales. El panel de la unidad y la tarjeta al pasar el ratón muestran la fase activa.</p>
      <div className="manual-callout">
        <strong>Consejo:</strong> los jefes con enorme HP necesitan foco coordinado y curación sostenida. En 1vBoss el jefe recibe mucho menos daño y golpea más suave, pero tu única unidad no tiene relevos: usa tus habilidades defensivas y la poción a tiempo.
      </div>
    </article>
  );
}

function Avanzado() {
  return (
    <article>
      <h3>Combos (multispell)</h3>
      <p>Muchas habilidades del cliente tienen una segunda pulsación o una cadena de pulsaciones. El motor lee el nodo <code>multispell</code>: tras lanzar la habilidad se abre una ventana de tiempo (por ejemplo 2,5 s en Golpe desgarrador, 4 s en Disparo rápido, 8 s en Enlace de almas). Mientras está abierta, el botón muestra la etiqueta <strong>COMBO</strong> y el siguiente hechizo; si vuelves a pulsar la misma tecla, se ejecuta el seguimiento con su propio coste, lanzamiento y enfriamiento. Si la ventana caduca sin completar el combo se aplica el enfriamiento de castigo (<code>timeoutcooldown</code>).</p>
      <p>Algunas cadenas se autoactivan (<code>autoactivatenextmultispell</code>, p. ej. Tiro de halcón o Puñetazo en picado) y otras permiten repetir el seguimiento dentro de la ventana (<code>castableonlyonce: false</code>, p. ej. Flecha Celeste de Furia del Cielo, con 0,5 s entre disparos). La IA también encadena combos.</p>
      <h3>Eventos activos</h3>
      <p>Los nodos <code>applyeffectoneventactive</code> registran escuchas en las unidades objetivo que se disparan cuando ocurre un evento: <code>AutoAttack</code> (p. ej. Flechas explosivas), <code>ReceiveDamage</code>/<code>ReceiveDirectDamage</code> (escudos reactivos, Salvavidas), <code>DoDirectDamage</code> (Furia de sangre, impulso de hacha), <code>SpellRemoved</code> (fin de escudo sagrado), <code>CastFinished</code>, <code>GotStunned</code>, <code>GotRooted</code> y <code>GotSlowed</code>. Cada escucha tiene duración, número de usos, probabilidad y destinatario (<code>self</code>, <code>enemy</code>, <code>groundatenemy</code>, etc.).</p>
      <h3>Habilidades especiales</h3>
      <ul className="manual-ul">
        <li><strong>Resurrección</strong> (W del bastón sagrado): resucita a un aliado derribado hace menos de 10 s con el 30 % de su salud. El aliado resucitado no puede volver a resucitarse durante 180 s. Los cadáveres resucitables muestran un aro dorado con una cruz en el campo; apunta con la habilidad y haz clic sobre ellos.</li>
        <li><strong>Triple patada</strong> (W de guantes): carga hacia el punto señalado (mínimo 5 m), golpea tres veces en un área de 4 m a lo largo de 0,5 s y arrastra hasta un jugador enemigo junto a ti si no es inmune.</li>
        <li><strong>Furia del Cielo</strong> (E del arco de cristal): salta al punto señalado, queda indetectable e intocable durante 3,75 s y abre la ventana de <strong>Flecha Celeste</strong> para disparar rayos de área (hasta 3,5 s, un disparo cada 0,5 s). Al terminar aplica su enfriamiento de 25 s.</li>
        <li><strong>Enlace de almas</strong> (E del bastón de naturaleza avaloniano): dos pulsaciones para elegir dos objetivos y conectarlos 5 s (haz azul). Dos aliados comparten el 50 % del daño recibido y el 75 % de la curación recibida; un aliado y un enemigo redirigen el 10 % del daño del aliado al enemigo y el 50 % de la curación del enemigo al aliado; dos enemigos se infligen el 10 % del daño recibido.</li>
      </ul>
      <h3>Cambiaformas</h3>
      <p>Los 8 bastones de cambiaformas T7 están disponibles en el editor (rama «Bastón de cambiaformas») y en las plantillas Pantera y Oso. En forma humana usan sus habilidades Q/W/E (Q y W compartidas, E = transformación). Al lanzar la transformación el personaje adopta la forma durante su duración (12 s pantera, 30 s oso, 20 s hombre lobo, etc.) con las estadísticas de <code>transformations.json</code> (salud, armadura, resistencias, daño, velocidad, alcance, bonos de daño de habilidad) y sus tres habilidades propias: Q y W de la forma y E para volver a la forma humana. Los hechizos de lanzamiento del tipo «Polimorfo» aplican al enemigo un estado polimorfo que le impide atacar y lanzar hechizos y lo ralentiza.</p>
      <p>La energía y la salud conservan su proporción al transformarse y al revertir; los enfriamientos humanos siguen corriendo mientras dura la forma. La duración es la del nodo <code>transformation</code> del cliente; el cambio automático al expirar revierte la forma.</p>
      <h3>Replays, exportación y análisis</h3>
      <p>Cada partida local graba la configuración inicial (modo, mapa, objetivo, semilla, equipos y jefes) y todas las órdenes aplicadas, incluidas las de la IA. La reproducción crea un mundo nuevo con la misma semilla y reaplica las órdenes en su tick exacto, por lo que el resultado es determinista. En la portada, «Replays» permite ver, descargar, eliminar e importar archivos JSON; durante el replay puedes pausar, cambiar la velocidad, arrastrar el deslizador de la línea de tiempo o hacer clic en un marcador (baja, habilidad, fase de jefe u objetivo) para reconstruir la partida en ese instante. En la pantalla de resultados puedes descargar el replay, exportar la tabla de resultados en CSV (incluye el objetivo), descargar un informe JSON con resumen, línea de tiempo, eventos y heatmap, y exportar una captura PNG cenital.</p>
      <h3>Comparador A/B estadístico</h3>
      <p>El comparador enfrenta los equipos Azul y Rojo con la IA normal en 3, 5, 10 o 20 semillas deterministas (hasta 120 s por batalla; también respeta el modo de objetivo elegido en la sala). Además de victorias y empates, muestra medias ± desviación estándar por bando de daño, DPS, curación, HPS, daño recibido, DTPS, unidades vivas, supervivencia media, tiempo medio de muerte, lanzamientos de habilidad, overheal y escudos absorbidos. La significancia aproximada usa una prueba z bilateral sobre la diferencia de victorias A−B por semilla con intervalo de confianza al 95 % y valor p; si p &lt; 0,05 la ventaja se marca como significativa. Puedes exportar el informe en CSV (una fila por semilla y resúmenes) o JSON (configuración, desviaciones, significancia y partidas).</p>
      <div className="manual-callout">
        <strong>Iconos:</strong> los objetos usan la API oficial de render de Albion (<code>render.albiononline.com/v1/item/…</code>). Las habilidades prueban primero la API oficial de hechizos con el <code>uisprite</code> del juego, después el identificador del hechizo, luego All Things Albion y, por último, el icono del objeto asociado (p. ej. la poción); si todo falla se muestran las iniciales.
      </div>
    </article>
  );
}

function Tutorial() {
  return (
    <article>
      <h3>Batalla de ejemplo</h3>
      <p>Desde la portada, pulsa <strong>Batalla de ejemplo</strong> y elige ritmo: tiempo real o por turnos. Se juega un 5v5 en Paso de las Tierras Altas con dos composiciones de plantilla; tú llevas el equipo Azul y una IA fácil lleva el Rojo.</p>
      <h3>Qué hace especial a la IA fácil</h3>
      <ul className="manual-ul">
        <li>Empieza a reaccionar a los 2,5 s y planifica/decide más despacio.</li>
        <li>No usa habilidades, pociones, activas de armadura ni de botas: solo se mueve y autoataquea.</li>
        <li>Tú tienes sanadores, tanque con CC, rangos y soporte; úsalo para aprender a encadenar habilidades.</li>
      </ul>
      <h3>Ejemplo 20v20 «Kiteo en escuadrones»</h3>
      <p>En el mismo diálogo de <strong>Batalla de ejemplo</strong>, la sección <strong>20 vs 20 · Kiteo en escuadrones</strong> carga una batalla con dos escuadrones por bando (Alfa en ranuras 1–10 y Bravo en 11–20), ancla del tanque y ciclo de kiteo por cooldowns ya activos. En la barra superior verás a la izquierda la vida y el estado de los escuadrones azules y a la derecha los rojos, con vivos, vida, Cargando/Reagrupando, % de habilidades listas y % agrupados; en el campo se dibuja el círculo de reagrupamiento del líder. La guía te pide seleccionar una unidad, mirar la barra de escuadrones, observar una retirada corta y la vuelta a cargar, y cambiar Ancla/Escuadrón/Control en caliente con la ficha inferior o <Key>G</Key>.</p>
      <h3>Ejemplos contra jefes</h3>
      <p>En el mismo diálogo, la sección <strong>Ejemplos contra jefes</strong> ofrece tres encuentros con habilidades y fases reales: <strong>5vBoss Constructor avaloniano</strong> (iniciación), <strong>10vBoss Caballero de Morgana</strong> (intermedio) y <strong>20vBoss Jefe de guerra</strong> (avanzado). Cada uno usa el equipo recomendado, el autopiloto activo y una <strong>escala de ejemplo</strong> indicada en la tarjeta (×0,6/×0,8, ×0,35/×0,25 y ×0,6/×0,7 de vida/daño) para que sean asequibles; para la escala estándar, inicia cualquier 1/5/10/20 vs Jefe desde la sala.</p>
      <h3>Guía interactiva</h3>
      <p>Durante la partida verás el panel «Guía de ejemplo» con siete pasos que se marcan solos al completarlos:</p>
      <ol className="manual-ol">
        <li><strong>Selecciona una unidad:</strong> clic izquierdo sobre una unidad azul o su tarjeta del panel derecho.</li>
        <li><strong>Muévete por el campo:</strong> clic derecho en el suelo. En tiempo real verás a las unidades desplazarse; en por turnos aparecerá una línea dorada de destino que se ejecutará al finalizar el turno.</li>
        <li><strong>Ataca a un enemigo:</strong> clic derecho sobre un rojo, o pulsa <Key>A</Key> y clic en el suelo para ataque-movimiento.</li>
        <li><strong>Lanza una habilidad Q:</strong> pulsa <Key>Q</Key> y después clic izquierdo sobre el objetivo o el suelo. Por ejemplo, Giro potente del martillo golpea en cono.</li>
        <li><strong>Lanza una habilidad E:</strong> pulsa <Key>E</Key> y elige objetivo. Con el tanque seleccionado, Placaje se lanza sobre el suelo cerca del grupo enemigo.</li>
        <li><strong>Bebe una poción:</strong> selecciona una unidad y pulsa <Key>1</Key>.</li>
        <li><strong>Gana la batalla:</strong> elimina a las cinco unidades rojas.</li>
      </ol>
      <div className="manual-callout">
        Si te atascas, pulsa <strong>Ocultar</strong> en la guía para ver mejor el campo y <strong>Mostrar guía</strong> para recuperarla. Desde la pausa o la propia guía puedes abrir este manual sin salir de la partida.
      </div>
    </article>
  );
}

function Ayuda() {
  return (
    <article>
      <h3>Problemas frecuentes</h3>
      <div className="manual-table-wrap">
        <table className="manual-table">
          <tbody>
            <tr><th>No se conecta el PvP online</th><td>Comprueba que el servidor de salas está arrancado: <code>npm run dev:full</code> en desarrollo o <code>npm start</code> tras <code>npm run build</code>. En desarrollo Vite usa :5173 y WebSocket :8877; en producción ambos van por :8877. En la demo estática de GitHub Pages el PvP online no está disponible a propósito: usa un paquete portable o el servidor local.</td></tr>
            <tr><th>El botón «Listo» está desactivado</th><td>Debes guardar tu equipo en la sala primero y que el rival también haya guardado el suyo. Si el anfitrión cambia modo, mapa o ritmo, los equipos guardados se descartan y hay que volver a guardarlos.</td></tr>
            <tr><th>Una habilidad no se lanza</th><td>Revisa el enfriamiento (número sobre el icono), la energía (coste ⚡), que la unidad no esté aturdida o silenciada y, en por turnos, que la orden esté en la lista «Órdenes preparadas».</td></tr>
            <tr><th>No puedo guardar una build</th><td>El editor muestra el motivo en «Validación»: normalmente una habilidad de otra ranura, un arma a dos manos con offhand o una habilidad marcada como No soportada.</td></tr>
            <tr><th>El rival no ve mis órdenes en por turnos</th><td>Las órdenes no se envían hasta que pulsas <strong>Finalizar turno</strong>. Hasta entonces puedes cambiarlas o retirarlas con <Key>S</Key>.</td></tr>
            <tr><th>La batalla online avanza lenta</th><td>El lockstep espera las tramas de ambos clientes. Si un jugador tiene la pestaña en segundo plano o mucha latencia, los turnos tardan más; vuelve a poner la pestaña en primer plano.</td></tr>
            <tr><th>¿Dónde están las estadísticas y fórmulas?</th><td>En el botón «Datos y fidelidad» de la portada y en los documentos <code>docs/FIDELITY.md</code>, <code>docs/DATA_PIPELINE.md</code> y <code>docs/PVP_PROTOCOL.md</code>.</td></tr>
            <tr><th>¿Cómo veo una partida anterior?</th><td>Las batallas locales se graban automáticamente (semilla + órdenes). En la portada pulsa «Replays» para reproducirlas, descargarlas o importar un JSON exportado. En la pantalla de resultados también puedes descargar el replay y exportar la tabla en CSV.</td></tr>
            <tr><th>¿Se guardan mis equipos y builds?</th><td>Sí, en la biblioteca local del navegador (localStorage). No se envían a ningún servidor; puedes borrarlos desde las mismas ventanas de biblioteca.</td></tr>
            <tr><th>¿Cómo pruebo el funcionamiento y el balance de forma automática?</th><td>Pulsa «Pruebas automáticas» en la portada o en la sala de preparación para lanzar una batería de batallas IA vs IA (PvP 5v5/10v10/20v20, jefes en 20vBoss/10vBoss… y rondas por turnos) con informe de victorias, daño, duración, zonas de aviso, errores y avisos; el modo <strong>Jefes</strong> audita si cada jefe en 5vBoss/10vBoss/20vBoss está equilibrado (victorias del jugador 30–70 %, timeouts ≤30 %). Por consola: <code>npm run sim:quick</code>, <code>npm run sim</code>, <code>npm run sim:check</code>, <code>npm run sim:full</code>, <code>npm run sim:boss</code> y <code>npm run sim:boss:check</code>; el detalle está en <code>docs/BALANCE.md</code>.</td></tr>
            <tr><th>El jefe no recibe el daño que esperaba</th><td>Los jefes tienen armadura, resistencia mágica y resistencia a CC propias de su ficha T8. En los modos 1vBoss, 5vBoss y 10vBoss el HP y el daño están escalados respecto a 20vBoss para que sean desafíos progresivos; consulta la ficha del jefe en la sala de preparación.</td></tr>
          </tbody>
        </table>
      </div>
      <h3>Atajos de teclado</h3>
      <p><Key>Q</Key> <Key>W</Key> <Key>E</Key> <Key>R</Key> <Key>D</Key> <Key>F</Key> <Key>1</Key> habilidades y poción · <Key>A</Key> ataque-movimiento · <Key>S</Key> parar · <Key>H</Key> mantener · Ctrl+<Key>1</Key>…<Key>6</Key> guardar grupo · Mayús+<Key>1</Key>…<Key>6</Key> recuperar grupo · <Key>Espacio</Key> pausa en tiempo real · <Key>Enter</Key> finalizar turno · <Key>Esc</Key> cancelar apuntado.</p>
      <h3>Buenas prácticas para probar composiciones</h3>
      <ul className="manual-ul">
        <li>Fija el mismo mapa y formato y cambia solo una build o una ranura entre batallas para aislar su impacto.</li>
        <li>En modo local ambos equipos son editables: puedes cargar la misma plantilla en Azul y Rojo y usar la «Revancha» para comparar.</li>
        <li>Usa el registro de combate, la tabla final y el comparador A/B para ver qué rol rindió más.</li>
        <li>En online, acuerda el ritmo (tiempo real o por turnos) antes de crear la sala; el anfitrión lo decide y el invitado lo ve en la sala.</li>
      </ul>
    </article>
  );
}
