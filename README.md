# Albion ZvZ RTS

Simulador táctico RTS de batallas ZvZ de **Albion Online** para **5v5, 10v10 y 20v20**, además de **encuentros PvE contra 8 jefes reales** en **1vBoss, 5vBoss, 10vBoss y 20vBoss**. Pensado para probar composiciones y builds antes de llevarlas al juego real.

- Todos los objetos y habilidades son **T7.0 (Normal, sin encantar)**, extraídos de [`ao-data/ao-bin-dumps`](https://github.com/ao-data/ao-bin-dumps) (commit fijado en `data/lock.json`) y compilados con un pipeline reproducible. También se compilan `mobs.json` (jefes PvE) y `transformations.json` (formas de cambiaformas).
- Motor de combate propio con las fórmulas del cliente: escalado por poder de habilidad e IP, armadura/resistencia mágica, resiliencia por foco, escalado de AoE, resistencia y repetición decreciente de CC, tiempos de lanzamiento y costes de energía.
- **Combos (multispell)** de varias pulsaciones con ventana, auto-lanzamiento y enfriamiento de castigo; **eventos activos** (`applyeffectoneventactive`); **Resurrección, Triple patada, Furia del Cielo y Enlace de almas**; **8 cambiaformas** con estadísticas y habilidades propias.
- **Una acción por unidad y turno** en WEGO (una nueva orden sustituye a la anterior y cada unidad lanza como máximo una habilidad por turno; además nunca se pueden lanzar dos habilidades en el mismo tick).
- **Suelo vs objetivo y casteo vs canalización**: cada habilidad se clasifica por tipo de objetivo (suelo con área, objetivo enemigo/aliado/cualquiera/derribado o propia) y por ejecución (instantánea, casteo o canalización por pulsos); mover, ser desplazado, aturdir o silenciar interrumpe tanto el casteo como la canalización.
- **Tiempos fieles al cliente**: enfriamiento = `@recastdelay` (0 significa sin enfriamiento: Fire Bolt, Ice Shard, Proyectil inestable, Imitar…), casteo = `@castingtime` (con reducción de casteo) y canalización = `initial + (pulsos − 1) × intervalo` (p. ej. Rayo de hielo 10 × 0,3 s = 2,7 s; Lluvia de flechas 1,5 s; Temblor sísmico 1,6 s; Artillería de fuego 1,5 s de casteo + 3,0 s de canal). Los pulsos respetan `IfChannelTick`, áreas ligadas a la canalización y `hitdelay` de cada ráfaga.
- **Zonas de aviso (telegráfico)**: las habilidades de área de los equipos enemigos marcan su zona de efecto/daño (círculo, cono o línea) y solo la resuelven al impactar, dando tiempo a moverse fuera. En PvE se marcan las del equipo enemigo; en PvP las de ambos bandos.
- **Iconos**: objetos desde la API oficial de render de Albion Online; habilidades desde la API oficial de hechizos (`/v1/spell/…`) con respaldo en All Things Albion y en el icono del objeto (p. ej. pociones), y fallback local de iniciales.
- **Vista de batalla 2.5D**: selector **Cenital / Isométrico** en la barra superior, rotación de cámara (botones de 45° o `Alt`+arrastrar), **desplazamiento libre por todo el mapa** (arrastrar con botón derecho o central, flechas del teclado o **minimapa clicable**), **doble clic en una unidad para centrar la cámara** y **zoom libre 45 %–350 %** con rueda del ratón centrado en el cursor o botones. Áreas de suelo, zonas de aviso, líneas de rango y clics se proyectan sobre el terreno, y las unidades y obstáculos se dibujan con volumen vertical ordenado por profundidad.
- **Gráficos y efectos procedurales**: terreno con grano, hierba animada, círculo rúnico y luciérnagas; fichas de unidad con bisel metálico, cuerpo isométrico con capa, tabardo, hombreras y gemas de clase, animaciones de caminar/atacar/impacto, auras de escudo/CC/casteo, proyectiles estilizados por tipo (flecha, fuego, escarcha, sagrado, naturaleza, arcano), explosiones con ondas y chispas, curas con motas y textos flotantes con «pop». Todo generado en canvas, sin assets externos.
- **Resumen de batalla en vivo y panel lateral ocultable**: panel derecho con pestañas **Resumen / Unidades / Registro** (estado persistido), filtros **Ambos / Mi equipo / Rival**, orden por daño, DPS, curación, recibido o nombre, y totales por equipo y por jugador: daño, **DPS**, curación, **HPS**, **overheal**, daño recibido, **DTPS**, **escudos absorbidos**, bajas, CC aplicado y desglose por habilidad con iconos, lanzamientos e impactos. Incluye barras comparativas por jugador y métrica; el botón **Resumen** de la barra superior oculta/muestra todo el panel lateral para ampliar el campo de batalla.
- **Builds de la comunidad**: 266 builds de 19 composiciones de [Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/) adaptadas a T7.0, accesibles desde la **sala** (botón **Plantillas Muspelmheim** en cada equipo: carga una composición completa o una build en la ranura elegida, con aviso de resultado) y desde el editor (botón **Comunidad**) con buscador y filtros por composición, contenido y rol; las sustituciones de objetos/habilidades se muestran en «Adaptada a T7.0». «Cargar plantilla ZvZ» restablece la plantilla integrada y muestra confirmación. Fuente fijada por commit en `data/albion-builds.lock.json` y `data/generated/community-builds.json`.
- **Códigos de build (`AZR1.…`)**: exporta e importa una build completa como texto corto desde el editor, con validación contra el dataset T7 al cargarla.
- **Movimiento táctico (Sprint B)**: pathfinding A* con suavizado de ruta alrededor de pilares, rocas y ruinas, y **formación en bloque** para órdenes de movimiento en grupo (destinos separados, sin amontonarse).
- **Cola de órdenes con `Mayús`** en tiempo real: encadena mover/atacar/atacar-mover/habilidad tras la orden actual (hasta 8 por unidad); `S` o una orden nueva cancelan la cola. Los replays y el online conservan la cola en las órdenes.
- **Posturas y prioridad de objetivo**: por unidad seleccionada, **Agresiva / Defensiva / Mantener** y prioridad **Más cercano / Menos salud / Sanador / Jefe-héroe**. El objetivo fijado se marca con una retícula roja y contador de foco; los cambios se registran como órdenes deterministas (compatibles con replays, turnos y online).
- **Audio procedural (WebAudio)**: golpes, lanzamientos por escuela (fuego, escarcha, sagrado, naturaleza, arcano, maldición, físico), curación, escudos, alerta de telegráficos enemigos, muertes y victoria/derrota, más clic de interfaz, sintetizados en el navegador sin ficheros ni assets externos; control de silencio y volumen en la barra superior (preferencias guardadas).
- **Línea de tiempo y mapa de calor (Sprint C)**: el motor muestrea cada 0,5 s salud, daño, curación, objetivo y posiciones por equipo y unidad, y registra eventos marcables (bajas, habilidades, fases de jefe y objetivo). El panel Resumen muestra curvas en vivo y postpartida; en un replay puedes pausar, arrastrar el deslizador o hacer clic en un marcador para reconstruir la batalla en ese instante exacto. La capa de **mapa de calor** (Daño / Bajas / Recorridos) se superpone en el campo y en el minimapa, y puede exportarse como captura PNG cenital (además de CSV/JSON de línea de tiempo e informe completo).
- **Comparador A/B estadístico**: 3, 5, 10 o 20 semillas deterministas con medias ± desviación estándar por bando de daño, DPS, curación, HPS, daño recibido, DTPS, supervivientes, supervivencia media, tiempo medio de muerte, lanzamientos de habilidad, overheal y escudos absorbidos; prueba de significancia aproximada (z bilateral, IC 95 %, valor p) y exportación de informe CSV/JSON.
- **Mapas y objetivos nuevos**: dos escenarios con cuellos de botella y cobertura (**Garganta de Cristal** y **Calzada de Ceniza**) y modos **Captura de puntos** (2 zonas por mapa que se capturan en 2,5 s, disputa bloquea la captura y las zonas controladas puntúan; objetivo por defecto 150 puntos) y **Reliquia** (recoger en el centro, llevar a la base rival y entregar 3 veces; cae al suelo si muere el portador y reaparece a los 6 s). El objetivo termina por puntuación o eliminación, se muestra en el HUD y el resultado, y se conserva en replays y CSV. La eliminación clásica sigue siendo el modo por defecto.
- **Jefes con fases**: cada jefe cambia al 70 % (fase 2) y al 35 % (fase 3) de vida con nombre propio, refuerzo acumulativo de daño/poder de habilidad, más velocidad y reducción de enfriamientos, escudo temporal y menor intervalo de decisión de su IA (0,4 s → 0,32 s → 0,24 s) para encadenar antes sus telegraphs; el cambio queda en el registro, el texto flotante y la línea de tiempo, y el hover/ficha muestra la fase activa. El dataset no incluye esbirros invocables.
- **Autopiloto táctico programable (Sprint D)**: **activado por defecto en todas las unidades** de todos los modos (el tutorial empieza en Manual para que la guía tenga sentido). Cada unidad tiene un **perfil de comportamiento** integrado por rol (tanque, sanador, DPS distancia, DPS melee, soporte) o **personalizado** con umbrales y **reglas avanzadas** por vida, energía, tiempo, enemigos/aliados en rango o porcentaje de supervivientes. El editor **Perfiles** de la sala permite crear, duplicar, editar y eliminar perfiles; se guardan en `localStorage` y viajan con los equipos y replays. El autopiloto emite los mismos comandos deterministas que un jugador (mover, atacar, atacar-mover, lanzar Q/W/E/D/R/F/1, mantener, postura y prioridad), esquiva telegraphs enemigos y respeta el modo **Auto/Manual** por unidad.
- **Intervención en caliente**: cada tarjeta de la sala y la ficha de unidad en batalla permiten cambiar una o varias unidades entre **Auto y Manual** y cambiar su perfil en mitad de la batalla; el atajo `G` alterna Manual/Auto sobre la selección. Cualquier orden manual dada a una unidad en Auto la pasa a Manual con aviso («Control manual») para que el autopiloto no sobrescriba la intervención, y puedes devolverla a Auto cuando quieras. Funciona en tiempo real local, por turnos, PvP online (las órdenes del autopiloto viajan en las tramas lockstep), replays e informe; el comparador A/B usa los perfiles y modos configurados de ambos equipos.
- Interfaz RTS en tiempo real: selección múltiple, **grupos de control**, **feedback visual de órdenes**, órdenes de movimiento/ataque/ataque-movimiento, habilidades Q/W/E/R/D/F/1, canalizaciones, pausa y velocidad 2× en modo local.
- Dos ritmos: **tiempo real** (pausa y 2× en local) y **por turnos WEGO** (ambos bandos planifican y se resuelven 2,0 s por turno).
- **Calidad de vida**: biblioteca local para guardar/cargar equipos, builds y perfiles de comportamiento, plantillas comunitarias de Muspelmheim, códigos de build compartibles, **comparador A/B estadístico** con IA/autopiloto, **replays deterministas** con importación/descarga, línea de tiempo con saltos y exportación de resultados en CSV/JSON/PNG.
- **Pruebas automáticas de batallas y balance**: botón «Pruebas automáticas» en la app y programa de consola (`npm run sim`, `sim:quick`, `sim:check`, `sim:full`) que ejecuta baterías IA vs IA (PvP 5v5/10v10/20v20, jefes en 1vBoss/5vBoss/10vBoss/20vBoss y rondas por turnos) y reporta victorias, métricas y anomalías (ver [`docs/BALANCE.md`](docs/BALANCE.md)).
- **Manual de instrucciones** dentro de la app (10 secciones, incluida **Autopiloto**) y en [`docs/MANUAL.md`](docs/MANUAL.md), además de una **batalla de ejemplo** guiada contra IA fácil.
- Dos modos de juego: **vs IA** (editas ambos equipos) y **PvP online** por salas privadas con código y simulación determinista lockstep, en tiempo real o por turnos.
- 136 tests unitarios/de simulación + comprobación de dataset + build de producción + 4 pruebas E2E con Chrome real.

> Proyecto no afiliado a Sandbox Interactive. Uso educativo y de teoría de composiciones.

---

## Descargas y releases

Cada release de GitHub incluye paquetes portables **sin necesidad de instalar Node.js** (runtime oficial incluido) para:

| Sistema | Archivo | Lanzador |
| --- | --- | --- |
| Windows x64 | `albion-zvz-rts-<versión>-windows-x64.zip` | `Iniciar.cmd` |
| Linux x64 | `albion-zvz-rts-<versión>-linux-x64.tar.gz` | `iniciar.sh` |
| macOS Apple Silicon | `albion-zvz-rts-<versión>-macos-arm64.zip` | `Iniciar.command` |
| macOS Intel | `albion-zvz-rts-<versión>-macos-x64.zip` | `Iniciar.command` |

Descomprime el paquete, ejecuta el lanzador y se abrirá `http://127.0.0.1:8877` (interfaz + relay WebSocket para PvP online). El puerto se puede cambiar con `PORT`. Cada paquete incluye `LEEME.txt`, la documentación, la licencia del runtime de Node.js y el ejecutable para tu sistema; el proceso de publicación, CI y empaquetado local está en [`docs/PUBLISHING.md`](docs/PUBLISHING.md).

**Release actual:** `v0.6.0` (Sprint D) — autopiloto táctico determinista por unidad, activado por defecto en todos los modos, con perfiles integrados y personalizados, reglas avanzadas, intervención Auto/Manual en caliente, perfiles guardados con los equipos y soporte en tiempo real, turnos, PvP online, replays y comparador (ver [`CHANGELOG.md`](CHANGELOG.md)).

**Demo online estática (GitHub Pages):** https://jpeinadov.github.io/albion-zvz-rts/ — permite probar en el navegador los modos vs IA, jefes PvE, tutorial guiado, editor de builds, biblioteca, comparador A/B, replays, pruebas de balance y vista 2.5D. No incluye el relay WebSocket, así que el PvP online muestra un aviso y requiere descargar un paquete portable o ejecutar el servidor local.

---

## Inicio rápido

Requisitos: Node 20+ (probado con Node 26) y npm.

```bash
npm install
npm run dev:full      # Vite en http://127.0.0.1:5173 + relay WS en :8877
```

Abre `http://127.0.0.1:5173`. También puedes arrancar por separado:

```bash
npm run dev           # solo interfaz
npm run dev:server    # solo relay WebSocket (necesario para PvP online)
```

Producción:

```bash
npm run build
npm start             # http://127.0.0.1:8877 (interfaz + WebSocket en el mismo puerto)
```

## Scripts

| Script | Qué hace |
| --- | --- |
| `npm run dev` / `dev:full` | Desarrollo de la interfaz / interfaz + relay |
| `npm run build` / `npm start` | Build de Vite / servidor de producción con estáticos + WS |
| `npm run data:sync` | Descarga `items.json`, `spells.json`, `localization.json`, `gamedata.json`, `mobs.json` y `transformations.json` del commit actual de ao-bin-dumps y actualiza `data/lock.json` |
| `npm run data:build` | Compila el dataset T7 (`data/generated/albion.json`: objetos, jefes, transformaciones y hechizos) y el informe de soporte |
| `npm run data:update` | `data:sync` + `data:build` |
| `npm run data:check` | Verifica el dataset contra `data/lock.json` y sus invariantes (incluidos jefes, iconos locales, cambiaformas y las 266 builds comunitarias adaptadas) |
| `npm run builds:import` / `builds:refresh` | Importa las builds de `xescugc/albion-builds` fijadas en `data/albion-builds.lock.json` / actualiza al último commit de `main` y regenera `data/generated/community-builds.json` |
| `npm test` | 136 tests (fórmulas, builds, combate, determinismo, simulación, turnos, jefes y fases, mecánicas avanzadas, telegráfico, objetivo/casteo/canalización, tiempos de habilidad, cámara 2.5D, resumen DPS/HPS/DTPS/overheal/escudos y habilidades, códigos de build, builds comunitarias, pathfinding/formación, cola de órdenes, posturas/prioridades, audio procedural, línea de tiempo/heatmap, mapas y objetivos, comparador estadístico, autopiloto/perfiles/reglas/online, QoL y batería de balance) |
| `npm run sim` / `sim:quick` / `sim:check` / `sim:full` | Pruebas automáticas de batallas y balance por consola (ver [`docs/BALANCE.md`](docs/BALANCE.md)) |
| `npm run validate` | `data:check` + typecheck + tests + build |
| `npm run release:local` / `release:all` | Build + empaqueta el target anfitrión / todos los targets (Windows x64, Linux x64, macOS arm64/x64) en `release/` con runtime Node incluido |
| `npm run release:package` | Empaqueta sin rebuild (`-- --target <os-arch>` o `--all`) |
| `VITE_BASE=./ VITE_STATIC_DEMO=1 npm run build` | Build relativo para la demo estática de GitHub Pages (sin PvP online) |
| `npm run e2e:local` / `e2e:online` / `e2e:turns` / `e2e:features` | Pruebas de navegador con Chrome + puppeteer-core (requieren `npm start` o `E2E_URL`): batalla local, PvP tiempo real, tutorial + PvP por turnos, y biblioteca/comparador/jefes/combos/grupos/replay |

### Actualizar los datos del juego

```bash
npm run data:update
npm run validate
```

`data:sync` fija el commit exacto en `data/lock.json`; `data:build` comprueba que los ficheros crudos coinciden con ese lock. Los crudos (`data/raw/`, ~150 MB) no se versionan; el dataset compilado (`data/generated/albion.json`, ~2,6 MB) sí.

Estado actual de la fuente: commit `d277a5cf8a` (2026-11-26), `http://github.com/ao-data/ao-bin-dumps`.

## Cómo jugar

> Manual completo paso a paso: [`docs/MANUAL.md`](docs/MANUAL.md) o el botón **📖 Manual de instrucciones** de la portada.

### Aprender con la batalla de ejemplo

En la portada pulsa **Batalla de ejemplo** y elige **Tiempo real** o **Por turnos**. Se juega un 5v5 contra una IA fácil (no usa habilidades ni pociones) con una guía interactiva de 7 pasos: seleccionar, mover, atacar, usar Q, usar E, beber poción y ganar.

### Flujo local vs IA

1. **Preparar batalla contra la IA**.
2. Elige **Formato PvP** (5v5 / 10v10 / 20v20) o un **Encuentro PvE** (1 vs Jefe / 5 vs Jefe / 10 vs Jefe / 20 vs Jefe) y, si es PvE, el jefe entre los 8 disponibles. Elige también mapa, objetivo y ritmo (**Tiempo real** o **Por turnos**), edita cualquier ranura con «Editar build» y ajusta el **control Auto/Manual** y el **perfil de comportamiento** de cada jugador.
3. **Iniciar batalla / encuentro**. Juegas con el equipo Azul; todas las unidades arrancan en **Auto** (el tutorial de ejemplo empieza en Manual), así que puedes dejar que la simulación evolucione sola o intervenir cuando quieras con órdenes manuales, cambios de perfil o alternando Auto/Manual.

### Encuentros contra jefes (PvE)

- 8 jefes T8 reales extraídos de `mobs.json`, con retrato local (`public/bosses/`), nombre ES/EN, estadísticas reales (HP, armadura, resistencia mágica, resistencia a CC, daño, velocidad, poder de habilidad) y hasta 7 habilidades de su IA con enfriamiento.
- Jefes incluidos: **Azaryon, el Dragón de Fuego**, **Constructor avaloniano**, **Capitán caballero avaloniano**, **Jefe de guerra**, **Caballero de Morgana**, **Basilisco de cristal avaloniano**, **Sir Bedivere (Rey herido de Avalon)** y **Archimaga avaloniana**.
- Escalado por tamaño de equipo (HP / daño): 1vBoss 3,5 % / 36 %; 5vBoss 15 % / 60 %; 10vBoss 32 % / 80 %; 20vBoss 100 % / 100 % (ficha real). Las plantillas del jugador son DPS de fuego en 1vBoss, y las plantillas ZvZ 5v5/10v10/20v20 en el resto.
- La IA del jefe (`BossAIController`) elige objetivos por rango, agrupa objetivos para habilidades de área y respeta enfriamientos/energía; - **Fases de jefe**: al 70 % de vida (fase 2) y al 35 % (fase 3), con nombre propio, refuerzo acumulativo de daño y poder de habilidad (×1,2 y ×1,25), +15 % de reducción de enfriamiento y velocidad, escudo del 6 %/10 % de vida máxima, enfriamientos pendientes a la mitad y decisiones de IA más rápidas (0,4 → 0,32 → 0,24 s) para encadenar telegraphs. El cambio queda en el registro, texto flotante, línea de tiempo y hover/ficha; el dataset no incluye esbirros invocables.
- Los jefes conservan su resistencia a CC real (87 380 / 99 999 en los datos del cliente), por lo que el control de masas apenas les afecta.

### Controles en batalla

| Entrada | Acción |
| --- | --- |
| Clic izquierdo | Seleccionar unidad; en vacío, iniciar caja de selección |
| Arrastrar con botón izquierdo | Seleccionar varias unidades |
| Mayús + clic | Añadir/quitar de la selección |
| Clic derecho | Mover; sobre enemigo, atacar; cancela apuntado de habilidad |
| `A` y clic izquierdo | Ataque-movimiento (avanzar atacando lo que se cruce) |
| `S` / `H` | Parar / mantener posición |
| `Q`, `W`, `E` | Habilidades del arma (con `COMBO` si hay multispell activo) |
| `R` | Habilidad activa del pecho |
| `D` | Habilidad activa del casco |
| `F` | Habilidad activa de las botas |
| `1` | Poción |
| `Ctrl`/`⌘` + `1…6` | Guardar la selección en un grupo de control |
| `Mayús`/`Alt` + `1…6` | Seleccionar el grupo de control 1–6 |
| Rueda del ratón sobre el campo | Zoom libre de la cámara (45 %–350 %), manteniendo el punto bajo el cursor |
| Arrastrar con botón derecho o botón central | Mover la cámara por cualquier parte del mapa (un clic derecho sin arrastre sigue siendo orden) |
| `Alt` + arrastrar | Girar la cámara en vista isométrica (arrastre horizontal continuo) |
| `←` `↑` `→` `↓` | Desplazar la cámara por el mapa (10 % del viewport por pulsación) |
| Doble clic en una unidad | Centrar la cámara en esa unidad |
| Minimapa (esquina inferior derecha) | Clic o arrastre para centrar la cámara; muestra unidades vivas y el encuadre actual |
| Botón **Resumen** (barra superior) | Mostrar u ocultar el panel lateral de resumen de batalla |
| Pestañas del panel lateral | **Resumen** (métricas en vivo), **Unidades** (roster y órdenes por turnos), **Registro** (combate) |
| **Cargar plantilla ZvZ** / **Plantillas Muspelmheim** / **Perfiles** / **Desactivar autopiloto** (sala de preparación) | Restablece la plantilla integrada con aviso / abre las 19 composiciones y 266 builds de Albion Builds · Muspelmheim / abre el editor de perfiles de comportamiento y reglas avanzadas / activa o desactiva el autopiloto de todas las ranuras del equipo |
| `G` | Alternar las unidades seleccionadas entre control Auto (autopiloto) y Manual |
| Ficha de unidad: **Control** / **Perfil** | Cambiar las unidades seleccionadas entre Auto/Manual y elegir su perfil de comportamiento en mitad de la batalla (también en la sala, por ranura) |
| `Mayús` + clic derecho / clic de habilidad (tiempo real) | Encolar la orden tras la orden actual de la unidad (mover, atacar, atacar-mover o habilidad; hasta 8). `S` o una orden normal cancelan la cola |
| Panel de unidad: **Postura** / **Prioridad** | Cambian la postura (Agresiva, Defensiva, Mantener) y la prioridad de objetivo (Más cercano, Menos salud, Sanador, Jefe/héroe) de las unidades seleccionadas |
| Botón de sonido y volumen (barra superior) | Silenciar/activar el audio procedural y ajustar su volumen (se recuerda en `localStorage`) |
| Sala: **Auto / Manual** y selector de perfil por tarjeta | Cada ranura arranca en Auto con su perfil por rol; puedes pasarla a Manual o elegir un perfil integrado/personalizado antes de empezar |
| Panel Resumen: **Línea de tiempo** | Curvas de salud, daño, curación y objetivo por equipo; marcadores de bajas (☠), habilidades (✦), fases de jefe (♛) y objetivo (⚑). En un replay, clic en un marcador o arrastrar el deslizador reconstruye la partida en ese instante |
| Panel Resumen: **Mapa de calor** | Capas Ninguno / Daño / Bajas / Recorridos superpuestas en campo y minimapa; botón **Exportar PNG** para descargar una captura cenital |
| HUD de objetivo (esquina superior izquierda) | Puntos o reliquias de cada equipo, meta y estado de zonas de captura (control, disputa, progreso) o de la reliquia (centro, en camino, en el suelo, reaparece) |
| `Espacio` | Pausa (solo tiempo real vs IA) |
| `Enter` | Finalizar turno (modo por turnos) |
| `Esc` | Cancelar apuntado |

Al pulsar una habilidad que requiere objetivo, la barra inferior indica el modo: clic izquierdo sobre el objetivo o el suelo para lanzarla; clic derecho o `Esc` para cancelar. Las unidades que no tengan esa habilidad, estén en enfriamiento o sin energía simplemente no la lanzan. Al confirmar una orden aparece un aviso breve (p. ej. «➜ Mover · 3 unidades») y un aro en el destino u objetivo.

### Tipos de objetivo, casteo y canalización

- **Habilidades de suelo (área)**: se apuntan con clic izquierdo a un punto del terreno. La vista previa dibuja el círculo de área sobre el punto (o el cono/línea que sale de tu unidad hacia el cursor para habilidades direccionales) y afectan a todas las unidades enemigas dentro de la zona. El botón de la habilidad muestra la etiqueta `SUELO` y el tooltip indica el radio (p. ej. «Suelo · área 3 m»).
- **Habilidades de objetivo**: requieren clic izquierdo sobre una unidad válida. La vista previa marca la unidad objetivo con un aro y esquinas (en gris si está fuera de rango) y, si el hechizo tiene área alrededor del objetivo, dibuja también ese radio. Si haces clic en el suelo no se lanzan. Etiquetas: `ENEM.` (enemigo), `ALIADO`, `PROPIA`, `CUALQ.` (cualquier unidad: Enlace de almas, Atadura, Marca de sacrificio, Intercambio, Sombra interior, Imitar, Prisión glacial, etc.) y `DERRIB.` (aliado derribado para Resurrección).
- **Casteo vs canalización**: las habilidades con **tiempo de casteo** muestran una barra amarilla sobre la unidad y se ejecutan al completarla; las de **canalización** muestran una barra azul segmentada por pulsos y aplican sus efectos repetidamente mientras duran (algunas tienen casteo y después canalización, p. ej. Artillería de fuego). El tooltip y el editor muestran «Instantánea», «Casteo X s», «Canalización D s · N pulsos cada X s» o ambos, con el enfriamiento base y, en combos, la ventana y el enfriamiento si caduca. La duración de canalización sigue la fórmula del cliente `initial + (pulsos − 1) × intervalo` y el primer pulso se aplica en `initial` (inmediato si es 0); el último coincide con el fin de la canalización. El enfriamiento empieza al activar la habilidad (también durante casteo/canalización) y las habilidades con `@recastdelay` 0 no tienen espera tras el casteo.
- **Interrupción al moverse**: si una unidad que está casteando o canalizando recibe una orden de movimiento/ataque (o es desplazada por empuje/tirón/arrastre, o es aturdida o silenciada), la habilidad se interrumpe en ambos casos: no termina su efecto ni aplica más pulsos. Un aliado que simplemente se cruza no interrumpe el casteo. Mientras la unidad castea o canaliza no se pueden lanzar otras habilidades con ella.
- En el editor de builds, la vista previa de cada habilidad indica su tipo de objetivo, el tipo de ejecución y si se interrumpe al moverse.

### Combos, habilidades especiales y cambiaformas

- **Multispell**: tras un lanzamiento inicial se abre la ventana del nodo `multispell` (2,5 s Golpe desgarrador, 4 s Disparo rápido, 6 s Imagen Fantasma, 8 s Enlace de almas…). El botón de la habilidad se ilumina con la etiqueta `COMBO` y muestra el siguiente hechizo; volver a pulsar la misma tecla ejecuta el seguimiento con su propio coste y enfriamiento. Si la ventana caduca se aplica el `timeoutcooldown`. Cadenas con `autoactivatenextmultispell` (p. ej. Tiro de halcón o Puñetazo en picado) se autoactivan al agotarse la ventana; `castableonlyonce: false` permite repetir el seguimiento dentro de la ventana (Flecha Celeste de Furia del Cielo, con intervalo mínimo de 0,5 s). La IA también encadena combos.
- **Eventos activos** (`applyeffectoneventactive`): escuchas registradas en unidades que disparan un hechizo al ocurrir `AutoAttack` (Flechas explosivas), `ReceiveDamage` / `ReceiveDirectDamage` (Salvavidas, escudos reactivos), `DoDirectDamage` (Furia de sangre, impulso de hacha), `SpellRemoved` / `SpellRemoved_TerminatedPrematurely` (fin de escudo sagrado), `CastFinished`, `GotStunned`, `GotRooted` o `GotSlowed`, con duración, usos, probabilidad y destinatario.
- **Resurrección** (W del bastón sagrado): revive a un aliado derribado hace menos de 10 s con el 30 % de salud; el resucitado no puede volver a ser resucitado durante 180 s. Los cadáveres resucitables muestran un aro dorado con una cruz; apunta con la habilidad y haz clic sobre ellos.
- **Triple patada** (W de guantes): carga hacia el punto señalado (mínimo 5 m), golpea 3 veces en 4 m durante 0,5 s y arrastra hasta un jugador enemigo junto al lanzador.
- **Furia del Cielo** (E del arco de cristal): salta al punto señalado, queda indetectable e intocable 3,75 s y abre la ventana repetible de **Flecha Celeste** (rayos de área de 4 m con 0,5 s entre disparos, hasta 3,5 s); al expirar aplica su enfriamiento de 25 s.
- **Enlace de almas** (E del bastón de naturaleza avaloniano): dos pulsaciones (ventana de 8 s) para elegir dos objetivos y conectarlos 5 s con un haz azul. Dos aliados comparten el 50 % del daño recibido y el 75 % de la curación recibida; aliado + enemigo redirigen el 10 % del daño del aliado al enemigo y el 50 % de la curación del enemigo al aliado; dos enemigos se infligen el 10 % del daño recibido.
- **Cambiaformas**: los 8 bastones T7 (`T7_2H_SHAPESHIFTER_*`) están en el editor (rama «Bastón de cambiaformas») y en las plantillas Pantera y Oso. En forma humana usan Q/W compartidas y E = transformación; al transformarse adoptan las estadísticas `*scaled` de `transformations.json` (salud, armadura, resistencias, daño, velocidad, alcance, bonos de daño de habilidad) y sus 3 habilidades propias (Q y W de la forma, E para volver a humano). La salud y la energía conservan su proporción; los enfriamientos humanos siguen corriendo durante la forma y la transformación revierte sola al agotarse su duración.

### Zonas de aviso (telegráfico)

Algunas habilidades de área de los equipos enemigos (jefes PvE, IA rival y, en PvP online, ambos jugadores) **marcan su zona de efecto/daño antes de aplicarla**:

- Se dibuja en el campo un círculo, cono o línea de peligro con el nombre de la habilidad, un relleno que avanza hacia el impacto y un aro interior que se encoge; la zona permanece visible durante todo el aviso.
- El efecto y el daño se resuelven en el momento del impacto (mínimo 1,0 s; si el hechizo tiene un `hitdelay` mayor, se usa ese tiempo + 0,1 s) y **solo afectan a las unidades que sigan dentro de la zona en ese instante**. Si la unidad se mueve fuera (o detrás del jefe en conos/líneas) antes del impacto, lo esquiva.
- En local (vs IA y jefes) se marcan las habilidades del equipo Rojo/IA; en PvP online se marcan las de ambos bandos. En replays se conserva la configuración de zonas de aviso.
- No se marcan hechizos de canalización, dash, arrastre, teletransporte, proyectil, enlace, combos ni transformaciones; tampoco áreas circulares de menos de 2 m o mayores de 16 m ni conos/líneas desproporcionados. Ejemplos marcados: barridos y rayo del Constructor avaloniano, aliento/ruptura/cola de Azaryon, golpe sísmico del Jefe de guerra, petrificación/fuego purificador/ataque de cola del Basilisco, golpe partidor de Sir Bedivere, rayo del cielo de la Archimaga y descarga de energía del Constructor.

### Reglas de build implementadas

- Cada unidad lleva arma, mano secundaria opcional, cabeza, pecho, botas, capa, poción y comida.
- Un arma a dos manos bloquea la mano secundaria; al cambiar a un arma a dos manos en el editor, la mano secundaria se descarta.
- Las elecciones de habilidad deben pertenecer a la ranura del objeto; el pecho tiene dos pasivas propias y el resto una.
- La validación bloquea guardar una build con errores (ranura inválida, habilidad de otro objeto, habilidad «No soportada»).
- Los datos de objeto son T7.0; los objetos artefacto conservan su IP propia (1025–1100).

### Biblioteca local, comparador A/B y replays

- **Equipos guardados**: en la sala de preparación, «Guardar equipo» guarda la composición del lado con un nombre; «Equipos guardados» permite cargarla en el lado activo, recortando o completando ranuras según el formato actual. Todo se guarda en `localStorage` y se revalida al cargar.
- **Biblioteca de builds**: en el editor, «Guardar build» (solo sin errores de validación) y «Cargar build».
- **Comparador A/B**: en la sala (modos PvP), «Comparar A/B» enfrenta tus equipos A (Azul) y B (Rojo) con el autopiloto táctico (perfiles y modos Auto/Manual configurados en la sala) en 3, 5, 10 o 20 semillas deterministas (hasta 120 s por batalla) y muestra % de victorias, medias ± desviación, DPS/HPS/DTPS, supervivencia, uso de habilidades, significancia aproximada y exportación CSV/JSON.
- **Replays**: las partidas locales se graban automáticamente (configuración inicial + todas las órdenes con su tick, IA incluida) y se reproducen de forma determinista con la misma semilla. En la portada, «Replays» permite ver, descargar, eliminar e importar JSON; en la pantalla de resultados puedes descargar el replay y exportar la tabla de resultados en CSV. El botón «Repetición» permite pausar y cambiar la velocidad.

### Modo por turnos

En modo por turnos el mundo está congelado durante la planificación: cada unidad tiene un rango de movimiento por turno (velocidad efectiva × 2,0 s) marcado con un aro azul; las órdenes de movimiento/ataque se recortan a ese rango. **Cada unidad solo puede preparar una acción por turno** (mover, atacar, atacar-mover o lanzar una habilidad): una orden nueva sustituye por completo a la anterior, incluidas habilidades ya preparadas, y no se pueden encadenar dos habilidades ni combinar movimiento y lanzamiento. Las órdenes se muestran como líneas y aros dorados/rojizos en el mapa y en la lista «Órdenes preparadas». No se aplican hasta finalizar el turno. Al pulsar **Finalizar turno** (o `Enter`), la IA planifica una única acción por unidad sobre el estado congelado, se aplican ambas órdenes y se resuelven 40 ticks (2,0 s) de combate; durante esa ventana el Mundo limita a una habilidad lanzada por unidad (y a una por tick en cualquier ritmo, por lo que nunca se lanzan dos habilidades al mismo tiempo). Enfriamientos y energía solo avanzan durante la resolución. En online por turnos ambos jugadores envían sus órdenes al finalizar y la ronda se resuelve cuando han llegado las dos tramas. Los encuentros contra jefe también funcionan por turnos (el jefe planifica una sola acción por turno con `BossAIController.planTurn`).

## Flujo PvP online

1. Un jugador crea sala (elige modo, mapa, ritmo y su equipo Azul); el otro se une con el código de 4 caracteres.
2. Ambos editan su composición, la guardan en la sala y pulsan **Listo**. El anfitrión puede elegir ritmo tiempo real o por turnos antes de empezar.
3. El servidor reparte una semilla y envía a ambos el mismo estado inicial.
4. **Tiempo real**: lockstep de 100 ms (2 ticks de 50 ms); ambos aplican primero Azul y después Rojo. **Por turnos**: WEGO con planificación en paralelo y resolución de 40 ticks al recibir las dos tramas.
5. Gana quien elimine al rival o tenga más vida al agotarse los 5 minutos.

El servidor **no ejecuta la lógica de combate**: solo valida equipos, gestiona salas y retransmite tramas. El protocolo está documentado en [`docs/PVP_PROTOCOL.md`](docs/PVP_PROTOCOL.md).

## Arquitectura

```
scripts/            sync-data.mjs, build-data.mjs, check-data.mjs, import-albion-builds.mjs, balance.mjs, dev.mjs, package-release.mjs, e2e-*.mjs
docs/               MANUAL.md, FIDELITY.md, BALANCE.md, DATA_PIPELINE.md, PVP_PROTOCOL.md, PUBLISHING.md, ROADMAP.md (índice en docs/README.md)
.github/            workflows/ci.yml (push/PR), release.yml (tags v* → releases multiSO) y pages.yml (demo estática en GitHub Pages)
data/               lock.json, albion-builds.lock.json, raw/ (ignorado), generated/albion.json + community-builds.json + build-report.json
server/             relay WebSocket + servidor estático de producción (--serve [--open])
src/data/           tipos y acceso al dataset (items, spells, reglas, jefes, transformaciones) y builds comunitarias (community.ts)
src/engine/         núcleo determinista: stats, builds, buildShare, presets, spellmath, world, navigation (A*), turnPlanning, ai, autopilot (controlador táctico), behavior (perfiles/reglas), bossai, bosses (fases), balance, storage, compare (estadístico), report, maps
src/net/            NetClient (salas) y LockstepSession
src/ui/             MainMenu, TeamBuilder, BuildEditor, CommunityBuildsModal, BuildCodeModal, BehaviorProfilesModal, BossPicker, CompareModal, BalanceModal, ReplayModal, LibraryModals, NetLobby, BattleScreen, BattleCanvas, BattleMinimap, BattleSummaryPanel, TimelineCharts (curvas/marcadores/heatmap), exportImage (PNG cenital), SfxControls, audio (WebAudio procedural), camera (proyección 2.5D), fx (efectos procedurales), ResultPanel, ManualModal
tests/              builds, buildshare, community, rules, simulation, turns, maps, bosses, mechanics, telegraph, targeting-casting, timings, camera, summary, sprintB (navegación/cola/posturas/audio), sprintC (timeline/heatmap/objetivos/fases/comparador), autopilot (perfiles/reglas/online/replays/comparador), qol, balance (vitest)
```

Separación clave: **el motor (`src/engine`) no depende de React**. `World` recibe un estado inicial y comandos; el renderizado lee su estado. La IA y el jugador emiten los mismos comandos.

## Pruebas automáticas de batallas y balance

- En la app, botón **Pruebas automáticas** (portada o sala de preparación): ejecuta una batería rápida o estándar y muestra una tabla con enfrentamientos, victorias A/B, duración media, daño/curación medios, zonas de aviso, errores y avisos; permite descargar el informe en JSON o texto.
- Por consola: `npm run sim` (batería por defecto), `npm run sim:quick` (~25 batallas en ~1 s), `npm run sim:check` (versión estricta para CI), `npm run sim:full` (5 semillas, 5 mapas, todos los tamaños de jefe 1/5/10/20, turnos y `--strict`).
- El programa (`scripts/balance.mjs`, motor en `src/engine/balance.ts`) acepta opciones como `--battles`, `--bossBattles`, `--modes`, `--maps`, `--bossSizes 1,5,10,20`, `--bosses all`, `--pvpDuration`, `--bossDuration`, `--turns`, `--pvpTelegraph both|b|none`, `--seed`, `--json ruta` y `--strict`. Ver [`docs/BALANCE.md`](docs/BALANCE.md).
- Comprueba automáticamente que todas las batallas terminan, que las métricas son finitas y no negativas, que la duración no excede el máximo, que en turnos no hay órdenes duplicadas por unidad ni más de un lanzamiento por unidad y turno, y avisa si una batalla no registra daño. Los mismos argumentos y semilla producen siempre el mismo informe.

## Fidelidad al juego

Toda la explicación de fórmulas, cobertura por hechizo y límites está en [`docs/FIDELITY.md`](docs/FIDELITY.md). Resumen:

- **Fiel (1562 hechizos)**: escalado, resistencias, escudos, CC, buffs/debuffs, DoT/HoT, condiciones de cargas, combos multispell, eventos activos, habilidades especiales y cambiaformas ejecutados desde los datos del cliente.
- **Adaptado (145)**: la parte principal funciona; canalizaciones/auras/cadenas poco frecuentes se aproximan.
- **Limitado (0)**.
- **No soportado (124)**: ayudantes internos o habilidades de objetos que no se permiten seleccionar (ningún objeto seleccionable tiene hechizos no soportados).
- **Armas T7**: 137 (129 armas de combate + 8 bastones de cambiaformas). **Jefes**: 8. **Transformaciones**: 8. **Hechizos alcanzables**: 1831.

Cada habilidad muestra un punto de color en la barra de habilidades y una insignia en el editor con su nivel de fidelidad.

## Validación

```bash
npm run validate
npm start &            # servidor de producción en :8877
npm run e2e:local      # menú → lobby → batalla local
npm run e2e:online     # dos pestañas reales creando sala, jugando y comparando estado
npm run e2e:turns      # manual + tutorial por turnos + sala PvP por turnos
npm run e2e:features   # biblioteca, comparador A/B, 1vBoss, iconos, grupos, feedback, replay
npm run sim:check      # batería automática de batallas y balance (sin errores ni avisos en CI)
```

`e2e:features` comprueba el autopiloto por defecto en la sala, el cambio Auto/Manual, el editor de perfiles personalizados con reglas avanzadas y su guardado con el equipo, el cambio de modo/perfil en caliente en batalla y con `G`, además de guardar/cargar equipos y builds, la biblioteca comunitaria de Albion Builds · Muspelmheim (266 builds, búsqueda de «patas de oso» y enlace a la página original), la carga directa de composiciones y builds comunitarias desde la sala con aviso y el restablecimiento de la plantilla ZvZ, los códigos de build `AZR1.`, el comparador A/B con 3 semillas (medias ± desviación, DPS/HPS/DTPS, significancia y exportación), un encuentro 1vBoss contra Azaryon, los iconos oficiales de hechizo, los grupos de control (`Ctrl+1`/`Mayús+1`), los filtros del resumen (Mi equipo), el minimapa y las flechas de cámara, los controles de postura/prioridad, la cola de órdenes con Mayús, el control de sonido, el aviso de feedback de órdenes, los 5 mapas y los modos de Captura de puntos y Reliquia (HUD, zonas, gráficas de línea de tiempo, capas de mapa de calor y exportación PNG), la reproducción de un replay con línea de tiempo, salto por deslizador y por marcador, resultado con gráficas postpartida y botones de exportación CSV/JSON/PNG. Por defecto usa Google Chrome de macOS; se puede ajustar con `CHROME_PATH`.

En GitHub, `.github/workflows/ci.yml` ejecuta `npm run validate` y `npm run sim:check` en cada push/PR, `.github/workflows/release.yml` empaqueta Windows/Linux/macOS y publica la GitHub Release con checksums al subir un tag `v*`, y `.github/workflows/pages.yml` valida, compila con `VITE_BASE=./ VITE_STATIC_DEMO=1` y despliega la demo estática en GitHub Pages. Guía completa: [`docs/PUBLISHING.md`](docs/PUBLISHING.md).

## Limitaciones conocidas

- Sin monturas de batalla, recolección, islas ni capas de reputación. El contenido PvE son los 8 jefes curados (fases por umbral de vida 70 %/35 %, sin oleadas de esbirros ni condiciones internas de la IA del cliente). El comportamiento del autopiloto es una capa de automatización del simulador, no una réplica de la IA del cliente.
- El modo online no tiene reconexión ni recuperación de estado; si un cliente se desconecta, la partida termina. Los jefes PvE y el comparador A/B son modos locales contra IA (no online).
- Algunas habilidades con canalizaciones ligadas al movimiento, auras, invocaciones (`spawnmob`) o cadenas complejas siguen marcadas como «Adaptado» y pueden no reproducir toda su casuística.
- El equilibrio no está ajustado: los datos son los del cliente a T7, pero la IA y el autopiloto son heurísticas programables (no la IA interna del cliente) y el escalado de jefes 1vBoss/5vBoss/10vBoss es una adaptación para que sean jugables (el 20vBoss usa el HP y daño reales de la ficha T8).
- La resistencia a CC de los jefes reales es enorme (87 380 o 99 999): el CC apenas los afecta, igual que en el cliente.

## Licencia y atribución

- Datos del juego: comunidad [ao-data/ao-bin-dumps](https://github.com/ao-data/ao-bin-dumps), generados desde Albion Online. Albion Online es propiedad de Sandbox Interactive GmbH.
- Fórmulas y referencias de mecánicas contrastadas con [All Things Albion](https://allthingsalbion.com/mechanics/), que documenta las fórmulas del cliente sobre los mismos volcados.
- Iconos de objeto y de hechizo: servicios de render de Albion Online (`render.albiononline.com`); respaldo de hechizos e iconos de jefes: `icons.allthingsalbion.com` (retratos de jefes descargados y servidos localmente en `public/bosses/`); si no hay red se muestran iniciales.
- Builds comunitarias: **[Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/)** ([repositorio](https://github.com/xescugc/albion-builds), commit fijado en `data/albion-builds.lock.json`). Se importan 266 builds de 19 composiciones adaptadas a T7.0 (objetos normalizados y habilidades validadas; las sustituciones quedan indicadas en la app). Todo el mérito de las builds originales es de la guild Muspelmheim / @xescugc; consulta su página para la versión original y completa.
- Código fuente y documentación: uso educativo, sin licencia permisiva explícita mientras no se añada un `LICENSE`; si quieres abrirlo con una licencia (MIT, Apache-2.0, etc.) basta con añadir el archivo y referenciarlo aquí.
- Paquetes portables: incluyen el runtime oficial de Node.js (licencia MIT y avisos incluidos en `node/LICENSE`) y la dependencia `ws` (MIT, incluida en el paquete), además de los avisos y atribuciones anteriores. No se redistribuyen los ficheros crudos de `ao-bin-dumps` (`data/raw/`), solo el dataset compilado T7.
