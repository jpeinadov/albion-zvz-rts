# Changelog

Todos los cambios relevantes de Albion ZvZ RTS se documentan en este archivo.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa versionado semántico (`MAJOR.MINOR.PATCH`).

## [0.9.0] — 2026-12-22

Batallas de ejemplo contra jefes y proceso reproducible de auditoría de equilibrio de jefes.

### Añadido / mejorado
- **3 batallas de ejemplo contra jefes** en el diálogo **Batalla de ejemplo** (portada) y accesibles desde la app: **5vBoss · Constructor avaloniano** (Iniciación), **10vBoss · Caballero de Morgana** (Intermedio) y **20vBoss · Jefe de guerra** (Avanzado). Usan el equipo recomendado para su tamaño, el autopiloto táctico por defecto, semilla fija y habilidades/fases reales del jefe; cada tarjeta declara la **escala de ejemplo** de vida/daño aplicada (×0,6/×0,8, ×0,35/×0,25 y ×0,6/×0,7). `BOSS_EXAMPLES`/`bossExampleById` viven en `src/engine/exampleBattles.ts` y los 3 ejemplos están verificados como jugables con victoria por eliminación en `tests/boss-examples.test.ts`.
- **Auditoría de equilibrio de jefes** (`runBossBalanceAudit`/`formatBossBalanceReport` en `src/engine/balance.ts`): simula cada jefe y tamaño con semillas deterministas, separa **victorias del jugador eliminando al jefe**, **victorias del jefe**, **timeouts** y **empates** (los timeouts ya no cuentan como victorias del jugador), registra `bossHpPct`/`bossAlive`/`bossPhase` por batalla y clasifica cada encuentro como Equilibrado / Demasiado difícil / Demasiado fácil / Timeouts excesivos / Inválido según la banda objetivo (30–70 % de victorias del jugador y ≤30 % de timeouts).
- **Proceso por consola y CI**: `npm run sim:boss` (8 jefes × 1/5/10/20 × 5 semillas, 240 s, autopiloto, ~11 s), `npm run sim:boss:quick` y `npm run sim:boss:check` (`--strict`: código 1 si algún encuentro queda fuera de la banda). Nuevo `scripts/boss-balance.mjs` con opciones `--battles`, `--duration`, `--bossSizes`, `--bosses`, `--controller`, `--minWin`, `--maxWin`, `--maxTimeout`, `--seed`, `--json`, `--jsonOnly`, `--strict`.
- **Modo Jefes en Pruebas automáticas**: la interfaz añade el modo **Jefes (1 semilla · 120 s)** + **Auditar jefes**, con tabla de Jug./Jefe/Timeout, % del jugador, vida restante del jefe, duración y estado, más descarga JSON/texto. `runBattleTest` admite `playerController: 'autopilot'` para medir la experiencia por defecto.
- **Resultado inicial de la auditoría** (documentado en `docs/BALANCE.md`): **0/32 encuentros equilibrados** con la escala estándar (31 demasiado difíciles y 1 demasiado fácil —10vBoss Constructor, 5/5 victorias—; 5 victorias del jugador, 140 del jefe y 15 timeouts en 160 batallas). El proceso deja los casos marcados para iterar escalas/composiciones/IA.
- **Pruebas**: nuevos `tests/boss-examples.test.ts` (2 tests) y caso de auditoría en `tests/balance.test.ts`; total **160 tests en 22 archivos**. `e2e:features` comprueba el modo Jefes del modal de balance y la apertura de un ejemplo contra jefe.

### Documentación
- `docs/BALANCE.md` ampliado con el proceso de auditoría de jefes, sus opciones y el resultado inicial; `docs/MANUAL.md`, `src/ui/ManualModal.tsx`, `src/ui/MainMenu.tsx`, `docs/ROADMAP.md`, `docs/FIDELITY.md`, `docs/DEVELOPMENT.md`, `docs/PUBLISHING.md` y `README.md` actualizados con ejemplos, auditoría y contadores (160 tests).

## [0.8.0] — 2026-12-21

Auditoría completa de habilidades y fidelidad del intérprete de hechizos.

### Corregido / mejorado (motor de hechizos)
- **`resetcooldowns`**: reinicia o reduce el enfriamiento de la ranura indicada (`mainhand1/2/3`, `armor`, `shoes`, `potion`, `transformationmainhand*`) con importe absoluto o relativo. Ahora funcionan Disparo rápido → Q, Destello de perspicacia → armadura, Rebanacuellos → W, Resurrección condicional, etc.
- **Casteo bajo CC**: se respetan `castablewhenstunned` y `castablewhensilenced` (Purificación, Cura purificadora, Toque sagrado, Bloque de hielo, Libérate, poción de limpieza, pociones de gigantismo/resistencia…), incluido el mantenimiento de casteos/canalizaciones permitidas bajo ese CC. El resto de habilidades sigue bloqueado.
- **Condiciones de reglas**: objetos con varias claves (`not`, `or`, `and`, `If*`) se evalúan en conjunción (con `not` de lista = negación del OR); se añadieron `IfSpellCategoryActive`, `IfOwnLoadPercent`, `IfTargetWeaponTypeEquipped`, `IfCharge` y `IfTargetIsTransformed`. Corrige capas que se activaban sin umbral/cooldown y condiciones compuestas de efectos.
- **Pasivas y eventos**: `applyeffectoneventpassive` dispara todos los eventos relevantes (`AutoAttack`, `CastFinished`, `CastStarted`, `ReceiveDamage`, `DoDamage`, `GotStunned/Rooted/Slowed/Silenced/TransformedByCC`, `SpellRemoved…`) evaluando sus condiciones y acumulando cargas con caducidad de 15 s y estados `dummy`/cooldown de capa. Se activan 41 pasivas de `CastFinished`, capas reactivas (Fort Sterling, Martlock, Bridgewatch, Thetford, Morgana…), dotes de armas y formas.
- **Flags de CC**: `ignorecrowdcontrolresistance`, `ignorebonusccdurationscaling`, `ignorediminishingreturns`, `donttriggerdiminishingreturns` e `ignoreabilitypowerscaling`; `damagebreakseffect`/`attackingbreakseffect`/`castingbreakseffect` (K.O. despierta al recibir daño, invisibilidad se rompe al actuar).
- **Knockback y pull**: se ejecutan aunque no tengan `time` y usan `distance`, `fromwhere` (`FromCaster`/`FromCollisionPoint`), `pullwhere` y `enddistance` (Remate despiadado 8 m atrás, Géiser, Intercambio, Carga fantasmal…).
- **Curación y drenaje**: `cannotreceivehealing` (Corte prohibido, Rocas místicas, Bloque de hielo); `healonhitpassive` (Drenar sangre de armas: % del daño de autoataque); `healonhit` de comidas con probabilidad, intervalo `updateinterval`, tope `maxhealpercentageperinterval` y sin borrarse a sí mismo.
- **Estadísticas**: `attackrangebonus` multiplicativo (×1,33/×1,5…); bonus vs monstruos (`bonusdefensevsmobs`, `bonusdamagevsmobs`, `bonusccdurationvsmobs`, `bonusccrvsmobs`) aplicados contra jefes; `bonusccrvsplayers`/`bonusccrvsmobs`; `energyregenerationbonus` y regeneración pasiva; `hitpointsmaxbonus`/`energymaxbonus` pasivos.
- **Daño y DoT**: `directattributechange` sin `effecttype` se interpreta como mágico (Maldición, Rayo vil, Rayo de hielo, Choque mágico, Aniquilar…); `attributechangeovertime` soporta `changetype: relativemax`, `ignorearmor`, `ignorebonusdamagescaling` e `ignoreabilitypowerscaling`; `Event` de golpe (`onHit`/`onSuccessfullHit`) y `valueoverride` por cargas (`IfCharge`).
- **Canalizaciones (`channelingspell`)**: `allowmovement` permite desplazarse sin cancelar la canalización (Torbellino, Descarga ártica, Rayo protector, Lluvia de estrellas, Rayo sagrado, Bloque de hielo…); sin él, moverse la cancela (Lluvia de flechas). Coste de energía por pulso (`energyusage`, absoluto o relativo) con interrupción al agotarse la energía, y **`endeffect`/`endeffecttarget`** al completar, cancelar o interrumpir según `cancelpreventsendeffects`/`interruptpreventsendeffects` (limpieza de Torbellino, Descarga de Pyroblast, arrastre final de Marca de sacrificio, Reanimación, Mimic…). Las áreas ocultas (`visible: false`, rastros y pulsos instantáneos) se resuelven sin retardo de reacción.
- **Rastros por distancia recorrida (`castspellafterdistancemoved`)**: seguimiento por unidad que lanza el hechizo al recorrer `castafterdistancemoved` metros o al agotar `castspellintervalnotenoughmovement` si no hay movimiento suficiente; `firstcastonapply` dispara el primero. Cubre Combustión (rastro de fuego del enemigo quemado), Paseo congelado, Suelo putrefacto e Imagen posterior (cancelación al alejarse 32 m).
- **Escudos e inmunidades**: `removeeffectoneventactive` retira la inmunidad a movimiento forzado de Protección arcana cuando su escudo se rompe antes de tiempo; `setcrowdcontroldiminishingreturns` normaliza el DR de limpiezas (`CLEANSE`) al limpiar un CC.
- **Nuevas mecánicas ejecutadas** (antes adaptadas): `channelingspell`, `castspellafterdistancemoved`, `removeeffectoneventactive`, `setcrowdcontroldiminishingreturns`, `chainspell` (Materia oscura, Esfera celestial, Corte de cadena), `storetargets`/`removestoredtargets`/`storedtarget` (Obelisco glacial, Imagen posterior, Protección divina, Orbe de fuego…), `invisibility` básica con ruptura, `aura` por pulsos periódicos (Enfebelecer, Estandarte real, Campo eléctrico, Auto combustión, Pasos gigantes…), requisitos de cargas `spellchargesrequired` en formas, y condiciones de `applyspell` con área por objetivo (limpiezas de equipo).
- **Datos**: reclasificación de 94 hechizos de Adaptado a Fiel tras implementar sus mecánicas: **1656 fieles / 51 adaptados / 0 limitados / 124 no soportados** de 1831 (503 seleccionables: **473 fieles / 30 adaptados**). `scripts/build-data.mjs` actualizado.
- **Tests**: nueva batería `tests/abilities-audit.test.ts` (12 tests) sobre datos reales; `tests/mechanics.test.ts` y `tests/turns.test.ts` ajustados (CDR de la tortilla avaloniana y curaciones pasivas de autoataque de la IA fácil); total **157 tests en 21 archivos**.

### Documentación
- [`docs/FIDELITY.md`](docs/FIDELITY.md) reescrito en su sección de intérprete con la auditoría completa, cobertura actualizada y limitaciones residuales (30 habilidades seleccionables adaptadas: 25 auras e invisibilidad); `docs/DATA_PIPELINE.md`, `docs/MANUAL.md`, `docs/DEVELOPMENT.md`, `docs/PUBLISHING.md`, `docs/ROADMAP.md`, `README.md` y ficha de datos de la app actualizados.

## [0.7.1] — 2026-12-20

Ajustes de HUD de escuadrones y del repliegue en kiteo.

### Mejorado
- **Vida de escuadrones azul/rojo simultánea en la barra superior**: cada equipo muestra ahora sus escuadrones bajo la barra de vida del equipo, con los **azules a la izquierda** y los **rojos a la derecha** visibles al mismo tiempo. Cada escuadrón incluye barra de vida propia (`hpPct` en `SquadStatus`), vivos/total, `%` de vida, estado `Cargando`/`Reagrupando`, `%` de habilidades listas, `%` agrupados y tooltip con nombre completo, líder y umbrales. Se eliminó el panel superpuesto que solo mostraba los escuadrones locales.
- **Repliegue de kiteo más corto y estable**: al entrar en `Regroup`, `World.updateSquadTactics()` fija una sola vez un punto de reagrupamiento (`getSquadRallyPoint`) entre 1,5 y 3,5 m detrás del centro del escuadrón y en dirección opuesta al enemigo. Todas las unidades Auto se mueven a ese punto fijo y quedan en `hold` esperando cooldowns, en lugar de perseguir un punto móvil que las hacía retroceder durante todo el reagrupamiento; al volver a cargar les cuesta mucho menos avanzar. Si no hay punto fijo, el repliegue de respaldo también usa un paso corto.
- Tests de escuadrones ampliados con `hpPct`, punto de reagrupamiento fijo y límite de desplazamiento del centro durante el reagrupamiento; `e2e:features` comprueba que la barra azul queda a la izquierda, la roja a la derecha, las 4 barras de vida y el estado `Reagrupando` en la barra superior.

### Documentación
- `docs/AUTOPILOT.md`, `docs/MANUAL.md`, manual in-app, `README.md` y `docs/DEVELOPMENT.md` actualizados con la nueva barra de escuadrones y el repliegue corto a punto fijo.

## [0.7.0] — 2026-12-20

Sprint E: escuadrones, anclas «mantenerse cerca de X» y ciclo de kiteo por cooldowns, con batalla de ejemplo 20v20 guiada.

### Añadido
- **Escuadrones (`squadId` `1`–`4`)**: `src/engine/squad.ts` define 4 escuadrones por defecto con nombre y ciclo de kiteo. Cada ranura pertenece a un escuadrón con centro, líder (primera unidad viva en orden de ranura), `readyPct` (% de habilidades clave listas) y `groupedPct` (% de vivas dentro del radio de reagrupamiento respecto al líder). El posicionamiento, kiteo, retirada y reagrupamiento del autopiloto usan el centro del escuadrón (con un solo escuadrón coincide con el del equipo).
- **Ancla «mantenerse cerca de X» (`anchor`)**: tipo `none`, `squad` (centro del escuadrón), `unit` (ranura concreta del mismo equipo) o `point` (coordenadas fijas), con radio en metros. Fuera del radio el autopiloto prioriza volver al ancla; si la unidad ancla muere, reserva determinista al siguiente tanque o sanador del escuadrón y luego al centro. Editable en sala, en la ficha de batalla y mediante comando `behavior` (`squadId`, `anchor`, `anchorRadius`).
- **Ciclo de kiteo por cooldowns**: `SquadKiteCycle` (`enabled`, `retreatBelowPct`, `engageAbovePct`, `regroupPct`, `rallyRadius`, `maxRetreatSec`, `coreKeys`). Director determinista en `World.updateSquadTactics()` (cada tick): `engage` → `regroup` si `readyPct < retreatBelowPct`; en `regroup` todo el escuadrón se repliega hacia su centro sin lanzar habilidades y vuelve a `engage` cuando `readyPct >= engageAbovePct` y `groupedPct >= regroupPct` (o vence `maxRetreatSec`). Transiciones registradas en log/timeline (`kind: 'squad'`, 🛡).
- **Nuevas métricas de reglas**: `selfCoreReadyPct`, `squadReadyPct` y `anchorDist` evaluables en perfiles personalizados con las acciones existentes; nuevos ejemplos `Kiter de escuadrón` y `Tanque anclado al escuadrón`.
- **UI**: `SquadConfigModal` (botón **Escuadrones** por equipo) para nombres, ciclo, umbrales, radio, tiempo y habilidades clave; selectores **Escuadrón** y **Ancla** (unidad/punto/radio) por tarjeta en la sala y en la ficha de batalla; **HUD de escuadrones** con estado, vivos, líder, % listas, % agrupados y barra de umbrales; círculo de reagrupamiento del líder y etiqueta de estado en el campo; indicador `E2` en roster y detalle en hover; marcador 🛡 en la timeline.
- **Batalla de ejemplo 20v20 «Kiteo en escuadrones»**: disponible en **Batalla de ejemplo → Ejemplo de kiteo** (tiempo real o por turnos). Dos escuadrones por bando (Alfa 1–10, Bravo 11–20), tanque como ancla de sus compañeros (≤7 m) y ciclo de kiteo activo; guía interactiva de 5 pasos y documentación en `docs/examples/squads-example.json`.
- **Persistencia y online**: escuadrones, anclas y ciclos viajan en equipos guardados (biblioteca local), replays (import/export), comparador A/B y salas online (el servidor sanea y retransmite `squads` en `create/join/setTeam/start`).
- **Tests**: 8 tests nuevos en `tests/squad.test.ts` (normalización, comandos, anclas/reservas, métricas de cooldown/ancla, orden de regreso al ancla, ciclo coordinado + determinismo, ejemplo 20v20 y persistencia en equipos/replays/online + validación del JSON de ejemplo); total **145 tests en 20 archivos**. `e2e:features` ampliado con selectores de escuadrón/ancla, editor de escuadrones y ejemplo 20v20 guiado.

### Documentación
- `docs/AUTOPILOT.md` (nueva sección 11 y métricas), `docs/examples/README.md`, `docs/examples/autopilot-profiles.json` (8 perfiles), `docs/examples/squads-example.json`, `README.md`, `docs/MANUAL.md` (§9 y §20), manual in-app, `docs/DEVELOPMENT.md`, `docs/README.md`, `docs/PUBLISHING.md` y `docs/ROADMAP.md` (Sprint E completado).

## [0.6.1] — 2026-12-19

Actualización y mejora de la documentación.

### Documentación
- **README orientado a usuarios**: reescrito y simplificado (de ~300 a ~150 líneas) con enlaces rápidos, descargas, inicio rápido, qué se puede hacer, autopiloto en 30 segundos, índice de documentación y atribución; el detalle técnico se movió a [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).
- **Nueva guía [`docs/AUTOPILOT.md`](docs/AUTOPILOT.md)**: funcionamiento del autopiloto, perfiles integrados con valores, orden de decisión, editor de perfiles, referencia de reglas/condiciones/acciones, seis recetas paso a paso, uso en simulaciones/comparador/turnos/online/replays, esquema JSON, solución de problemas y buenas prácticas.
- **Nuevos ejemplos en [`docs/examples/`](docs/examples/)**: `autopilot-profiles.json` con seis perfiles personalizados completos (tanque iniciador, sanador de escuadrón, hostigador kiter, asesino de sanadores, escolta de sanadores y tanque con espera) y `README.md` explicando su uso y esquema.
- **Nueva [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)**: requisitos, scripts, estructura, arquitectura/determinismo, datos, pruebas, validación, E2E, CI, límites técnicos y convenciones.
- `docs/README.md` (índice), `docs/MANUAL.md` (§20 y enlaces a la guía/ejemplos), manual in-app y `docs/PUBLISHING.md` actualizados; `tests/autopilot.test.ts` valida los perfiles JSON de ejemplo; total **137 tests en 19 archivos**.

## [0.6.0] — 2026-12-19

Sprint D: autopiloto táctico programable por unidad, perfiles y reglas avanzadas.

### Añadido
- **Autopiloto determinista por unidad** (`src/engine/behavior.ts`, `src/engine/autopilot.ts`): emite los mismos comandos que un jugador (mover, atacar, atacar-mover, lanzar habilidades Q/W/E/D/R/F/1, mantener, postura y prioridad) usando solo información visible, sin aleatoriedad, y registra todo en `World`. Por defecto **todas las unidades arrancan en Auto** con el perfil de su rol (el tutorial empieza en Manual para conservar la guía interactiva); el controlador incluye prioridad de objetivo, posicionamiento (vanguardia/retaguardia/mantener/escoltar), kiteo, retirada, curación con umbrales, poción, uso selectivo de ranuras de habilidad y **esquiva de telegraphs enemigos**.
- **Perfiles integrados y personalizados**: tanque, sanador, DPS distancia, DPS melee y soporte; editor **Perfiles** en la sala (`BehaviorProfilesModal`) para crear, duplicar, editar y eliminar perfiles con campos base y **reglas avanzadas** (condiciones por vida propia/energía/vida del aliado más herido/tiempo/enemigos o aliados en rango/supervivientes, operadores y acciones que sobrescriben postura, prioridad, posicionamiento, habilidades, esquiva o umbrales). Persistencia local en `albion-zvz-behaviors-v1` y guardado de perfiles/instantáneas junto a los equipos y replays.
- **Control Auto/Manual e intervención en caliente**: botón Auto/Manual y selector de perfil por ranura en la sala (más botón para activar/desactivar el autopiloto de todo el equipo); en batalla, selectores **Control** y **Perfil** en la ficha de unidad para la selección, atajo `G` para alternar Manual/Auto, indicadores `AUTO`/`MAN` en roster/hover/ficha y aviso claro. Cualquier orden manual sobre una unidad en Auto la pasa a Manual («Control manual») para que el autopiloto no sobrescriba la intervención.
- **Comando determinista `behavior`**: cambia modo y/o perfil (con instantánea opcional del perfil) como orden persistente que no consume la acción del turno; queda en `recordedCommands`, timeline (marcador ⚙), replays y frames online.
- **Integración completa**: tiempo real local (autopiloto para ambos equipos según perfiles; IA clásica en tutorial, IA de jefe en PvE), por turnos WEGO local (`autopilotTurnCommands`, plan de una acción por unidad Auto), PvP online tiempo real (proveedor de órdenes en `LockstepSession` por trama) y por turnos (`TurnLockstepSession.submitLocal` añade el plan Auto), servidor actualizado para validar/retransmitir `behaviors` iniciales por lado, replays con comportamientos iniciales y comandos `behavior`, y **comparador A/B** usando autopiloto táctico cuando recibe los comportamientos de los equipos.
- **UI**: tarjetas de la sala con modo/perfil, modal Perfiles con reglas avanzadas, ficha de unidad con Control/Perfil y pill de estado, contador de unidades en Auto en la selección y roster, tarjeta hover con control/perfil, y nueva sección **Autopiloto** en el manual in-app (10 secciones).
- **Tests**: 10 tests nuevos en `tests/autopilot.test.ts` (Auto por defecto, comandos behavior, reglas avanzadas, determinismo, exclusión de manuales, esquiva de telegraphs, batalla 20v20, planificación por turnos, online por turnos, perfiles/equipos guardados, replays y comparador con perfiles); total **136 tests en 19 archivos**. `e2e:features` ampliado con autopiloto por defecto, cambio Auto/Manual, editor de perfiles con reglas, guardado con equipo, cambio de perfil en caliente y `G`.

### Documentación
- README, manual in-app (nueva pestaña Autopiloto), `docs/MANUAL.md` (§20), `docs/ROADMAP.md` (Sprint D completado), `docs/PUBLISHING.md` y `docs/FIDELITY.md` actualizados; versión `0.6.0` en `package.json`/`package-lock.json`.

## [0.5.1] — 2026-12-18

Corrección de la carga de plantillas en la sala de preparación.

### Corregido
- **«Cargar plantilla ZvZ»** no daba feedback visual si el equipo ya contenía la plantilla predeterminada (que es la que se carga al abrir la sala) y parecía no hacer nada. Ahora aplica la plantilla integrada, activa el lado y muestra un aviso claro («Plantilla ZvZ cargada en Equipo Azul/Rojo (N builds)»).
- **Plantillas de Albion Builds · Muspelmheim (xescugc)** solo eran accesibles desde el editor de builds. Ahora cada equipo editable de la sala tiene un botón visible **Plantillas Muspelmheim** que abre el modal comunitario con una sección para cargar directamente una de las 19 composiciones completas en el equipo (adaptada al número de ranuras, con recorte o relleno desde la plantilla ZvZ) o una build individual en la ranura de destino elegida. El modal del editor («Comunidad») mantiene su comportamiento.

### Añadido
- Helper `communityCompTeam` en `src/data/community.ts` para adaptar composiciones comunitarias a 5/10/20 ranuras sin mutar las builds originales; nuevo test en `tests/community.test.ts`; total **126 tests en 18 archivos**.
- `e2e:features` comprueba el aviso de «Cargar plantilla ZvZ», la sección de carga de composiciones y builds por ranura en la sala y la restauración de la plantilla.

## [0.5.0] — 2026-12-18

Sprint C: análisis avanzado, comparador estadístico, mapas/objetivos nuevos y jefes con fases.

### Añadido
- **Línea de tiempo y eventos deterministas**: `World` muestrea cada 0,5 s (`TIMELINE_STEP`) salud, daño, curación, objetivo y posiciones por equipo/unidad en `timelineSamples`, y registra `timelineEvents` (muertes, lanzamientos de habilidad, fases de jefe y eventos de objetivo). `World.heatmapData()` agrega daño recibido en celdas de 1 m, bajas y recorridos por unidad. Nuevo `BattleTimelinePanel`/`TimelineCharts` en el panel Resumen con curvas de salud, daño, curación y objetivo en vivo y postpartida, marcadores clicables y controles de capa **Mapa de calor** (Ninguno / Daño / Bajas / Recorridos) superpuesta en `BattleCanvas` y `BattleMinimap`, con **Exportar PNG** cenital (`exportBattleSnapshot`).
- **Replay sincronizado**: pausa, deslizador reconstructivo (`seekReplay` reconstruye el mundo aplicando las órdenes grabadas hasta el tick elegido) y salto a marcadores de eventos; el replay conserva la línea de tiempo y muestra las gráficas postpartida en el resultado.
- **Comparador A/B estadístico**: `compareTeams` ampliado con medias ± desviación estándar muestral por bando de daño, DPS, curación, HPS, daño recibido, DTPS, supervivientes, supervivencia media, tiempo medio de muerte, lanzamientos de habilidad, overheal y escudos absorbidos; prueba de significancia aproximada (z bilateral, IC 95 %, valor p) y exportación CSV/JSON (`compareCsv`, `compareReportJson`). La UI permite 3/5/10/20 semillas y respeta el objetivo elegido.
- **Dos mapas nuevos**: **Garganta de Cristal** y **Calzada de Ceniza**, con cuellos de botella, rocas de cobertura y zonas de captura/reliquia validadas sin solaparse con obstáculos.
- **Modos de objetivo**: `ObjectiveKind` (`elimination`/`points`/`relic`) en `WorldSetup`, setup de replay y UI de sala (selector Objetivo). **Captura de puntos** con zonas disputadas, captura de 2,5 s, 2 puntos/s por zona y meta de 150; **Reliquia** con recogida automática, entrega en base, caída al morir, reaparición a los 6 s y meta de 3. Terminan por puntuación/reliquia (`reason: 'points' | 'relic'`), eliminación o desempate por objetivo al agotarse el tiempo; `MatchResult.objectiveScore` y el HUD, resultado, replays, CSV y exportaciones los reflejan. Replays antiguos sin objetivo se interpretan como eliminación.
- **Jefes con fases**: `bossPhaseSteps`/`bossPhaseName`/`bossThinkInterval` en `bosses.ts`; cada jefe cambia al 70 % (fase 2) y 35 % (fase 3) de vida con nombre propio, +20 %/+25 % daño y poder de habilidad, +15 % de reducción de enfriamiento y velocidad, escudo del 6 %/10 % de vida máxima, enfriamientos pendientes a la mitad, evento de timeline/log/texto flotante y decisión de IA más rápida (0,4 → 0,32 → 0,24 s) para encadenar telegraphs. `UnitState.bossPhase`/`bossPhaseName` se muestran en ficha y hover. Sin esbirros invocables en el dataset.
- **Exportaciones**: `src/engine/report.ts` genera informe JSON completo (resultado, resumen, timeline, eventos, heatmap), CSV de resultados con objetivo y CSV de línea de tiempo; el resultado añade **Informe JSON** y **Exportar imagen** junto a replay y CSV.
- **Tests**: 12 tests nuevos en `tests/sprintC.test.ts` (timeline/eventos/heatmap, mapas y zonas, puntos, reliquia con caída y entrega, persistencia de objetivo en replays, fases de todos los jefes, terminación 1vBoss/5vBoss, comparador estadístico, determinismo y objetivo comparado); total **125 tests en 18 archivos**. `e2e:features` ampliado con objetivos, timeline/heatmap, replay con saltos por deslizador y marcador, comparador y exportaciones.

### Documentación
- `README.md`, manual in-app, `docs/MANUAL.md`, `docs/ROADMAP.md` (Sprint C completado), `docs/PUBLISHING.md` y `docs/BALANCE.md` actualizados; versión `0.5.0` en `package.json`/`package-lock.json`.

## [0.4.0] — 2026-12-18

Sprint B: jugabilidad, movimiento táctico y audio procedural.

### Añadido
- **Pathfinding y formación**: nuevo `src/engine/navigation.ts` (A* en rejilla de 0,75 m con 8 vecinos, suavizado por visibilidad y caché de celdas por mapa/radio). `moveToward` sigue waypoints rodeando pilares, rocas y ruinas, con replanificación al cambiar el destino; las órdenes de movimiento/ataque-movimiento en grupo calculan **destinos de formación** desplegados en bloque (`World.formationTargets`), también en la planificación por turnos.
- **Cola de órdenes con `Mayús`** (tiempo real): `Command.queue` y `UnitState.orderQueue` (máx. 8) permiten encadenar mover/atacar/atacar-mover/lanzar tras la orden actual; se ejecutan al completar movimiento, ataque o lanzamiento/canalización; `S`, «Mantener» o una orden normal cancelan la cola. La cola viaja en `recordedCommands`, replays, online en tiempo real y por turnos.
- **Posturas y prioridades de objetivo**: `Stance` (`aggressive`/`defensive`/`hold`) y `TargetPriority` (`nearest`/`lowestHp`/`healer`/`boss` — jefe o, si no, el enemigo con más daño acumulado) por unidad, con comandos `stance`/`priority` deterministas. Defensiva mantiene el comportamiento previo; agresiva persigue dentro de rango ampliado; mantener solo responde en alcance cercano. Retícula roja animada y contador de foco (`×N`) sobre el objetivo de las unidades seleccionadas; selectores de postura/prioridad en la ficha de unidad y en la tarjeta al pasar el ratón.
- **Audio procedural WebAudio** (`src/ui/audio.ts`, `SfxControls`): señales `world.sfx` (solo UI, sin afectar a la simulación) para golpes, lanzamientos por escuela, curación, escudos, alerta de telegráfico enemigo, muertes, victoria/derrota y clic de interfaz; síntesis con osciladores, ruido y envolventes, limitación de frecuencia y control de silencio/volumen persistido en la barra superior.
- **Visualización**: ruta de navegación dibujada en las líneas de orden, siguiente orden encolada en ámbar discontinuo, indicador «Cola: N» en ficha/unidad.
- **Tests**: 7 tests nuevos en `tests/sprintB.test.ts` (ruta alrededor de obstáculos, formación, cola mover→mover/mover→poder, cancelación, órdenes tácticas en turnos, posturas, prioridades y señales de audio deterministas); total **113 tests en 17 archivos**.

### Documentación
- README, manual in-app y `docs/MANUAL.md` actualizados con pathfinding/formación, cola con Mayús, posturas/prioridades, foco visible y control de sonido; `docs/ROADMAP.md` marca el Sprint B como completado; `docs/PUBLISHING.md` actualizado a 113 tests y release actual.

## [0.3.0] — 2026-12-18

Sprint A: usabilidad, análisis inmediato y builds comunitarias.

### Añadido
- **Builds comunitarias de Albion Builds · Muspelmheim**: importadas 266 builds de 19 composiciones desde `xescugc/albion-builds` (commit fijado en `data/albion-builds.lock.json`, fuente del 2026-12-17), normalizadas a T7.0 y validadas contra el dataset (`data/generated/community-builds.json`). Nuevo botón **Comunidad** en el editor con buscador y filtros por composición, contenido y rol, iconos, desglose de sustituciones «Adaptada a T7.0» y enlace a la página/repositorio originales; referencia también en portada, «Datos y fidelidad», manual, README y `docs/DATA_PIPELINE.md`. Scripts `npm run builds:import` / `builds:refresh` y validación en `data:check`.
- **Códigos de build compartibles (`AZR1.…`)**: botón **Código** en el editor para copiar la build actual o pegar/importar un código; validación T7 al decodificar (`src/engine/buildShare.ts`, `src/ui/BuildCodeModal.tsx`).
- **Resumen de batalla (Sprint A)**: pestañas persistidas **Resumen / Unidades / Registro** en el panel lateral; filtros Ambos / Mi equipo / Rival; orden por Daño, DPS, Curación, Recibido o Nombre (preferencias en `localStorage`); barras comparativas por métrica; definiciones DPS/HPS/DTPS; nuevas métricas de **overheal** y **escudos absorbidos** por jugador y por habilidad (registradas en `statsTotals.overheal`, `statsTotals.shieldAbsorbed` y `AbilityStatTotals`). El desglose por habilidad muestra daño, curación eficaz, escudos absorbidos y overheal.
- **Cámara**: desplazamiento con flechas `←↑→↓` (10 % del viewport), doble clic en una unidad para centrar la cámara, y **minimapa clicable/arrastrable** con mapa completo, obstáculos, unidades vivas, foco y polígono del encuadre actual.
- **Tests**: 6 tests nuevos (códigos de build, builds comunitarias, desplazamiento con flechas, sobrecuración y absorción de escudos); total **106 tests en 16 archivos**.

### Documentación
- README, manual in-app y `docs/MANUAL.md` actualizados con Comunidad, códigos de build, pestañas/filtros del resumen, overheal/escudos, flechas, doble clic y minimapa.
- `docs/DATA_PIPELINE.md` §7 documenta la fuente, lock, reglas de adaptación y comandos de importación; `docs/ROADMAP.md` marca el Sprint A como completado.

## [0.2.0] — 2026-12-18

### Añadido
- **Gráficos y efectos procedurales (canvas 2D)**: terreno con grano, hierba animada por viento, círculo rúnico pulsante, luciérnagas y atmósfera; fichas de unidad con bisel metálico, cuerpo isométrico (capa, tabardo, hombreras, cinturón, gema de armadura e insignia de mano secundaria), animaciones de caminar/atacar/impacto, auras de escudo, aturdimiento (estrellas), ralentización, transformación y casteo/canalización; proyectiles estilizados según su tipo (flecha, fuego, escarcha, sagrado, naturaleza, arcano); explosiones con ondas y chispas, curas con motas y cruces ascendentes, enlaces de almas con haz y partículas, textos flotantes con efecto «pop» y zonas de aviso con brillo, runas y marcas radiales.
- **Cámara libre**: desplazamiento por todo el mapa arrastrando con el botón derecho o central, zoom libre 45 %–350 % con la rueda centrada en el cursor o botones, zoom porcentual visible, restablecer cámara siempre disponible y giro de 45° / `Alt`+arrastrar en isométrico. Un clic derecho sin arrastre sigue emitiendo órdenes.
- **Resumen de batalla lateral y ocultable**: panel derecho con el botón **Resumen** en la barra superior para ocultar/mostrar todo el panel; totales por equipo y por jugador con daño, DPS, curación, HPS, daño recibido, DTPS, bajas, CC aplicado y desglose por habilidad (icono, daño/curación, lanzamientos e impactos) al hacer clic en cada jugador. El motor registra `statsTotals.bySpell` (incluidos ataques básicos, DoT/HoT, reflejos y enlaces) y expone `World.battleSummary()` en vivo.
- 4 tests nuevos: cámara con pan/zoom hacia el cursor (8 tests en `tests/camera.test.ts`) y resumen de batalla con atribución por habilidad y métricas por segundo (2 en `tests/summary.test.ts`); total **100 tests**.

## [0.1.0] — 2026-12-18

Primera versión pública del simulador. Incluye:

### Motor de combate
- Motor RTS determinista propio con las fórmulas del cliente de Albion Online: escalado por poder de habilidad/IP, armadura y resistencia mágica, resiliencia por foco, escalado de AoE (+8 % por objetivo), resistencia y repetición decreciente de CC, escudos, DoT/HoT, healing sickness y costes de energía.
- Datos T7.0 reales de `ao-data/ao-bin-dumps` (commit fijado en `data/lock.json`): 137 armas (129 de combate + 8 bastones de cambiaformas), 18 manos secundarias, cascos, petos, botas, capas, pociones, comidas, 8 jefes T8 y 8 transformaciones; 1831 hechizos (1562 fieles, 145 adaptados, 0 limitados).
- Combos (`multispell`) con ventana, auto-lanzamiento y enfriamiento de castigo; eventos activos (`applyeffectoneventactive`); Resurrección, Triple patada, Furia del Cielo, Enlace de almas y cambiaformas.
- Casteo vs canalización con tiempos del cliente (`@castingtime`, pulsos de canalización, `hitdelay`), cooldowns `@recastdelay`, CDR y `timeoutcooldown` de combos.
- Habilidades de suelo vs objetivo (`ground`, `enemy`, `ally`, `self`, `any`, `corpse`), interrupción de casteo/canalización al moverse o recibir CC y zonas de aviso (telegráfico) de 1,0 s para habilidades de área enemigas.
- Modos de juego: tiempo real con pausa/velocidad 2× y por turnos WEGO (una acción por unidad y turno, resolución de 2,0 s).
- PvE contra 8 jefes T8 con escalado 1vBoss/5vBoss/10vBoss/20vBoss y IA específica de jefes.
- IA para equipos PvP, 3 mapas, 3 ritmos y simulación determinista con semilla.

### Interfaz
- Lobby vs IA y PvP online (salas privadas con código, relay WebSocket sin lógica de combate, tiempo real y turnos).
- Editor de builds con validación, biblioteca local de equipos y builds, comparador A/B, replays deterministas con importación/exportación y exportación CSV de resultados.
- Batalla RTS: selección múltiple y caja de selección, grupos de control (`Ctrl`/`⌘`/`Mayús` + `1…6`), órdenes de movimiento/ataque/ataque-movimiento, feedback visual de órdenes, tooltips completos, tarjeta de unidad al pasar el ratón, registro de combate y guía interactiva de ejemplo.
- **Vista de batalla 2.5D**: selector Cenital / Isométrico, rotación de cámara (botones 45°, `Alt`+arrastrar), desplazamiento libre y zoom 45 %–350 % (rueda/botones). Proyección afín del suelo para áreas, telegráficos, líneas de rango y apuntado; unidades y obstáculos con volumen vertical y orden por profundidad.
- Iconos de objetos y hechizos desde la API oficial de render de Albion Online con respaldos locales.

### Pruebas y calidad
- 96 tests unitarios y de simulación (fórmulas, builds, combate, determinismo, turnos, jefes, mecánicas, telegráfico, objetivo/casteo/canalización, tiempos, cámara 2.5D, QoL y balance).
- Batería automática de batallas y balance (`sim`, `sim:quick`, `sim:check`, `sim:full`) con validación estricta en CI y desde la propia app.
- 4 pruebas E2E con Chrome real (`e2e:local`, `e2e:online`, `e2e:turns`, `e2e:features`).
- Validación de dataset (`data:check`), typecheck de TypeScript y build de producción (`npm run validate`).

### Documentación y distribución
- Manual de usuario completo (`docs/MANUAL.md` y manual in-app), fidelidad (`docs/FIDELITY.md`), balance (`docs/BALANCE.md`), pipeline de datos (`docs/DATA_PIPELINE.md`), protocolo PvP (`docs/PVP_PROTOCOL.md`) y guía de publicación (`docs/PUBLISHING.md`).
- Empaquetado portable sin dependencias para **Windows x64**, **Linux x64**, **macOS arm64** y **macOS x64** con runtime oficial de Node.js incluido, lanzadores nativos y sumas SHA-256.
- **Demo estática en GitHub Pages** (https://jpeinadov.github.io/albion-zvz-rts/): build con rutas relativas (`VITE_BASE=./`) y bandera `VITE_STATIC_DEMO=1`, con todos los modos locales y un aviso claro para el PvP online (requiere relay WebSocket y no está disponible en Pages).
- GitHub Actions: CI en cada push/PR, workflow de Release automático al publicar un tag `v*` y despliegue continuo de la demo estática en GitHub Pages.
