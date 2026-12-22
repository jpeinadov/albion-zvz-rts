# Próximos pasos — Roadmap de producto

Estado de partida: **v0.9.0** (motor T7 con fidelidad al cliente auditada: 1656/1831 hechizos fieles y 473/503 seleccionables, PvE/PvP, online, vista 2.5D con cámara libre, gráficos y efectos procedurales, resumen de batalla lateral, línea de tiempo con mapa de calor, comparador A/B estadístico, cinco mapas con objetivos de Captura de puntos y Reliquia, jefes con fases, autopiloto táctico programable por unidad con perfiles/reglas avanzadas, escuadrones con ancla y ciclo de kiteo por cooldowns, batalla de ejemplo 20v20 guiada, batallas de ejemplo contra jefes y auditoría de equilibrio de jefes, y demo estática en GitHub Pages). Las propuestas siguientes se agrupan en **usabilidad**, **jugabilidad** y **análisis**, con impacto/esfuerzo orientativos y criterios de aceptación.

## 1. Usabilidad (corto plazo, bajo riesgo)

| Prioridad | Propuesta | Detalle | Criterio de aceptación |
| --- | --- | --- | --- |
| P1 | **Panel de resumen con pestañas, orden y filtros** | Pestañas «Resumen / Unidades / Registro»; ordenar por daño, DPS, curación o recibido; filtro «mi equipo / rival / ambos»; definiciones de DPS/HPS/DTPS en tooltips; estado abierto/cerrado persistido en `localStorage`. | Puedo alternar pestañas y ordenar sin perder la selección; el estado se conserva al recargar. |
| P1 | **Cámara más cómoda** | Teclas de flecha para desplazar, doble clic en unidad para centrar, opción «seguir unidad seleccionada», minimapa clicable con viewport, presets de zoom (100 %/150 %/200 %). Evitar WASD porque W es habilidad. | Flechas y minimapa mueven la cámara; doble clic centra una unidad y el seguimiento se desactiva al mover manualmente. |
| P1 | **Editor de builds más rápido** | Buscador y filtros por rama/rol (tanque, cura, DPS cuerpo a cuerpo/distancia), favoritos, builds recientes y **código de build** importable/exportable (texto corto compartible) con validación. | Puedo encontrar un arma/habilidad escribiendo y compartir una build mediante un código que otro usuario carga sin errores. |
| P2 | **Ayuda contextual y atajos** | Panel de atajos con `?` o `Ctrl+/`, tour ampliado con el resumen de batalla y la cámara, hints dinámicos según la acción seleccionada. | La tecla `?` abre/cierra la chuleta de atajos sin interferir con habilidades. |
| P2 | **Accesibilidad y legibilidad** | Modo de contraste alto/colores para daltonismo, escalado de HUD, opción para ocultar números flotantes, foco de teclado visible y etiquetas ARIA en controles nuevos. | Las unidades siguen siendo distinguibles por forma/etiqueta además de por color; navegación básica por teclado en modales. |
| P3 | **Persistencia de preferencias** | Guardar mapa, ritmo, formato, filtros y estado del panel; perfiles de equipo completo; import/export de biblioteca. | Recargar la app restaura el último formato/mapa/ritmo y la biblioteca se puede migrar entre navegadores. |

## 2. Jugabilidad (medio plazo, mayor impacto)

| Prioridad | Propuesta | Detalle | Criterio de aceptación |
| --- | --- | --- | --- |
| P1 | **Movimiento táctico y pathfinding** | Evitar obstáculos con A*/navmesh ligero, formación de grupo (frente/retaguardia), cola de órdenes con `Mayús` en tiempo real (mover → habilidad → atacar), y evitar aglomeración excesiva. | Un grupo rodea pilares/rocas sin atascarse; la cola de dos órdenes se ejecuta en orden y se cancela con `S`. |
| P1 | **Prioridades y posturas de IA/unidades** | Posturas Agresiva / Defensiva / Mantener con prioridades de objetivo (más cercano, menos salud, sanador, héroe/jefe) configurables por unidad; foco marcado visible. | Cambiar la postura modifica el objetivo elegido en una batalla reproducible y queda registrado en el replay. |
| P1 | **Mapas y objetivos** | Dos mapas nuevos con cuellos de botella/zonas de cobertura; modo «capturar punto» o «reliquia» con puntuación y tiempo límite; variantes de niebla/lluvia con efecto visual (no alteran reglas salvo indicarlo). | Un modo de objetivo termina por puntos además de por eliminación y aparece en resultado, replay y CSV. |
| P2 | **Audio procedural / SFX** | Sonidos sintetizados con WebAudio (golpes, hechizos por escuela, curación, alerta de telegráfico, UI) con control de volumen y silencio; sin assets externos. Opcional: packs CC0 si se decide incluir assets. | Botón de silencio persistente; los SFX no retrasan la simulación ni rompen determinismo. |
| P2 | **Turnos WEGO más táctiles** | Fantasma/previsualización de la trayectoria, estimación de daño/CC esperado, deshacer última orden, plantillas de órdenes por rol y resolución paso a paso opcional. | Puedo deshacer la última orden antes de finalizar turno y ver el alcance/telegráfico previsto. |
| P2 | **Jefes más ricos** | Fases por umbral de vida, invocaciones de esbirros (si están en los datos), telegraphs encadenados y poses/animaciones procedurales; escalado revisado tras pruebas de balance. | Cada jefe tiene al menos un cambio de fase observable y las batallas 1vBoss/5vBoss siguen terminando sin errores. |
| P3 | **Draft/contrapick y modo espectador** | Fase de selección con turnos y bans usando biblioteca de builds; modo observador en online con ambos equipos visibles y resumen en vivo. | Se puede crear una partida con draft y un tercer cliente observa sin enviar órdenes. |

## 3. Análisis (alto valor para teoría de composiciones)

| Prioridad | Propuesta | Detalle | Criterio de aceptación |
| --- | --- | --- | --- |
| P1 | **Métricas avanzadas por habilidad** | Registrar **overheal** (curación desperdiciada), **daño absorbido por escudos**, mitigación por armadura/MR, daño físico/mágico/verdadero, tiempo vivo, participación en bajas, uptime de CC y DR, exactitud de impactos. | El resumen muestra efectividad real (curación eficaz vs total, escudos absorbidos) y los totales cuadran con el daño de `playerSummaries`. |
| P1 | **Gráficas de batalla en vivo y postpartida** | Serie temporal de daño/curación/HP por equipo, barras por jugador; integración en replay con línea de tiempo y marcadores de habilidades/bajas; exportación de captura PNG además de CSV/JSON. | Durante y después de la batalla se ven curvas actualizadas y el replay permite saltar a un evento marcado. |
| P1 | **Comparador A/B estadístico** | Comparar no solo victorias: DPS/HPS/DTPS medios, supervivencia, tiempo de muerte, uso de habilidades; intervalos/desviación por semilla, tabla de significancia aproximada y exportación de informe. | Con 10 semillas muestra medias ± desviación y % de victorias con detalle por bando. |
| P2 | **Mapa de calor y análisis posicional** | Heatmap de muertes, zonas de mayor daño recibido y recorridos por unidad en replay; opción de superponer en vista cenital. | Se puede activar/desactivar la capa de calor y exportar la imagen. |
| P2 | **Pruebas de balance desde la UI** | Lanzar matriz de enfrentamientos (builds guardadas A/B) en segundo plano (Web Worker), con umbral de avisos configurable, guardado de experimentos y comparación entre parches de datos. | La UI no se congela con 100+ batallas y los informes quedan guardados/reutilizables. |
| P3 | **Diagnóstico de errores de ejecución** | Panel de advertencias: habilidades sin uso, daño cero, curas desperdiciadas >X %, muertes sin reacción, órdenes ignoradas, explicando la causa y la unidad afectada. | Cada batalla produce una lista priorizada de hallazgos exportable. |

## Secuencia recomendada

1. **Sprint A (usabilidad + análisis inmediato)** — ✅ **completado**: pestañas/orden/filtros del resumen con persistencia, overheal/escudos absorbidos y barras por jugador, atajos de cámara (flechas, doble clic, minimapa clicable), código de build compartible (`AZR1.`), e importación de las 266 builds comunitarias de Albion Builds · Muspelmheim adaptadas a T7.0.
2. **Sprint B (jugabilidad)** — ✅ **completado**: pathfinding A* con suavizado alrededor de obstáculos y formación en bloque, cola de órdenes con `Mayús` (con cancelación por `S` y soporte en replays/online/turnos), posturas Agresiva/Defensiva/Mantener y prioridades (cercano/menos salud/sanador/jefe-héroe) con foco visible, y audio procedural WebAudio con silencio/volumen.
3. **Sprint C (análisis avanzado + contenido)** — ✅ **completado**: timeline sincronizada con replay y heatmap, comparador A/B estadístico con informe exportable, dos mapas nuevos y modos de objetivo (Captura de puntos y Reliquia), y jefes con fases.
4. **Sprint D (automatización y simulación programable)** — ✅ **completado**: autopiloto táctico determinista por unidad activado por defecto, perfiles por rol y personalizados con reglas avanzadas, intervención Auto/Manual en caliente, perfiles guardados con equipos, y soporte en tiempo real, turnos, PvP online, replays y comparador.
5. **Sprint E (escuadrones y kiteo coordinado)** — ✅ **completado**: escuadrones 1–4 con centro/líder propios, ancla «mantenerse cerca de X» (escuadrón, unidad o punto con radio y reserva por tanque/sanador/centro), ciclo determinista Cargar → Retirar/Reagrupar → Cargar por cooldowns de habilidades clave, métricas `selfCoreReadyPct`/`squadReadyPct`/`anchorDist`, HUD y visualización del círculo de reagrupamiento, y batalla de ejemplo 20v20 guiada en portada.
6. **Sprint F (auditoría de habilidades y fidelidad)** — ✅ **completado**: revisión de los 1831 hechizos alcanzables y corrección de enfriamientos (`resetcooldowns`), casteo bajo CC, condiciones compuestas, pasivas/eventos, flags de CC, knockback/pull por distancia, curación/drenaje, estadísticas PvE/PvP, tipos de daño, DoT relativos, cadenas, objetivos guardados, canalizaciones con movimiento/coste por pulso/endeffect, rastros por distancia (`castspellafterdistancemoved`), `removeeffectoneventactive`, `setcrowdcontroldiminishingreturns`, auras e invisibilidad básica; 1656 fieles / 51 adaptados / 0 limitados (473/30 seleccionables).
7. **Sprint G (jefes de ejemplo y auditoría de equilibrio)** — ✅ **completado**: 3 batallas de ejemplo contra jefes (Constructor 5vBoss, Caballero de Morgana 10vBoss, Jefe de guerra 20vBoss) con escala de ejemplo declarada en la interfaz, y proceso `npm run sim:boss`/`sim:boss:quick`/`sim:boss:check` + modo Jefes de Pruebas automáticas que clasifica los 32 encuentros (8 jefes × 4 tamaños) en equilibrados / demasiado difíciles / demasiado fáciles / timeouts excesivos, separando victorias por eliminación y timeouts.

### Estado del Sprint F

- [x] Intérprete de hechizos ampliado en `src/engine/world.ts` y clasificador actualizado en `scripts/build-data.mjs`; dataset recompilado con **1656 hechizos fieles, 51 adaptados, 0 limitados y 124 no soportados** de 1831 (503 seleccionables: 473/30).
- [x] 12 tests nuevos en `tests/abilities-audit.test.ts` (reset de cooldowns, castable under CC, `cannotreceivehealing`, flags de CC y sueño, pasivas/eventos/capas, drenaje de vida, auras, invisibilidad, cadenas, objetivos guardados, knockback por distancia, Martlock, bonus PvE y alcance multiplicativo, canalizaciones, rastros de movimiento, Protección arcana y DR de limpieza); total actual **160 tests en 22 archivos**.
- [x] `docs/FIDELITY.md` con la auditoría completa, cobertura y limitaciones residuales; documentación y ficha de datos actualizadas.

### Estado del Sprint G

- [x] `runBossBalanceAudit`/`formatBossBalanceReport` en `src/engine/balance.ts`, CLI `scripts/boss-balance.mjs` y modo **Jefes** en `BalanceModal`; soporte de `playerController: 'autopilot'` en `runBattleTest` y métricas `bossHpPct`/`bossAlive`/`bossPhase`.
- [x] `BOSS_EXAMPLES`/`bossExampleById` en `src/engine/exampleBattles.ts` integrados en el diálogo **Batalla de ejemplo** y en la sala; los 3 ejemplos están verificados como jugables con autopiloto en `tests/boss-examples.test.ts`.
- [x] Auditoría inicial documentada en `docs/BALANCE.md`: 0/32 encuentros equilibrados con la escala estándar (31 demasiado difíciles, 1 demasiado fácil); `sim:boss` deja el proceso listo para iterar escalas y comprobar mejoras con `--strict`.

### Estado del Sprint E

- [x] Escuadrones y anclas en `src/engine/squad.ts`, `World` y `AutopilotController`; comandos `behavior` con `squadId`, `anchor` y `anchorRadius`; timeline con eventos `squad` (🛡) y métricas de reglas nuevas.
- [x] Editor **Escuadrones** (`SquadConfigModal`) y selectores de escuadrón/ancla/punto/radio en sala y batalla; HUD de escuadrones, círculo de reagrupamiento en el campo y detalle en ficha/hover/roster.
- [x] Persistencia en equipos guardados, replays (import/export), comparador A/B y salas online (saneado/retransmisión de `squads` en servidor).
- [x] Batalla de ejemplo **20v20 · Kiteo en escuadrones** con guía interactiva y `docs/examples/squads-example.json`; dos perfiles nuevos con reglas de cooldowns/ancla en `docs/examples/autopilot-profiles.json`.
- [x] 8 tests nuevos en `tests/squad.test.ts`; total actual **145 tests en 20 archivos**; `e2e:features` ampliado con escuadrones, anclas, editor y ejemplo 20v20.

### Estado del Sprint D

- [x] Autopiloto determinista por unidad (`src/engine/behavior.ts` + `src/engine/autopilot.ts`): perfiles integrados por rol, perfiles personalizados con reglas avanzadas por vida/energía/tiempo/rango/supervivientes, esquiva de telegraphs, posicionamiento/kiteo/retirada, uso de habilidades y poción.
- [x] Auto activado por defecto en todas las unidades de todos los modos (tutorial en Manual por defecto, configurable) y cambio Auto/Manual o de perfil por unidad en la sala y en mitad de la batalla (selectores, botón de equipo, `G`, aviso claro; una orden manual pasa la unidad a Manual).
- [x] Editor **Perfiles** (crear, duplicar, editar, eliminar) con persistencia local y guardado de perfiles/instantáneas junto a los equipos y replays.
- [x] Integración en tiempo real local, por turnos WEGO, PvP online (lockstep y turnos con tramas/planes del autopiloto y comportamientos iniciales validados por el servidor), replays deterministas y comparador A/B con perfiles.
- [x] 10 tests nuevos en `tests/autopilot.test.ts`; total actual **137 tests en 19 archivos**; `e2e:features` ampliado con autopiloto en sala, editor de perfiles, guardado con equipo, cambio en caliente y `G`.

### Estado del Sprint C

- [x] Línea de tiempo determinista (muestreo cada 0,5 s) con curvas de salud, daño, curación y objetivo por equipo, sincronizada con el reloj en vivo y con el replay (pausa, deslizador reconstructivo y salto a marcadores de bajas, habilidades, fases de jefe y objetivo).
- [x] Mapa de calor de daño recibido (celdas de 1 m), bajas y recorridos por unidad, superpuesto en campo y minimapa, con exportación de captura PNG cenital además de CSV/JSON de línea de tiempo e informe.
- [x] Comparador A/B con 3/5/10/20 semillas: medias ± desviación estándar de daño/DPS/curación/HPS/recibido/DTPS/supervivientes/supervivencia/tiempo de muerte/lanzamientos/overheal/escudos, prueba de significancia aproximada (z bilateral, IC 95 %, p) e informe CSV/JSON.
- [x] Dos mapas nuevos (Garganta de Cristal y Calzada de Ceniza) con cuellos de botella y cobertura, validados contra obstáculos y zonas.
- [x] Modos de objetivo: **Captura de puntos** (zonas disputadas, captura de 2,5 s, 2 puntos/s por zona, meta 150) y **Reliquia** (recoger, llevar a base, soltar al morir, reaparecer, meta 3); terminan por puntuación o eliminación y aparecen en HUD, resultado, replay y CSV.
- [x] Jefes con dos transiciones de fase observables (70 % y 35 %): nombre propio, refuerzo acumulativo de daño/poder/velocidad/enfriamientos, escudo, evento de timeline/log y menor intervalo de decisión de la IA para telegraphs encadenados; 1vBoss/5vBoss/20vBoss siguen terminando sin errores.
- [x] 12 tests nuevos en `tests/sprintC.test.ts`; total actual **137 tests en 19 archivos**; E2E ampliado con objetivos, timeline/heatmap, replay con saltos, comparador y exportaciones.

### Estado del Sprint B

- [x] Pathfinding A* y suavizado de ruta en `navigation.ts`; unidades que rodean pilares/rocas/ruinas.
- [x] Formación en bloque para mover/atacar-mover en grupo (tiempo real y planificación por turnos).
- [x] Cola de órdenes con `Mayús` (mover/atacar/atacar-mover/lanzar), cancelación con `S`, límite de 8 y registro en `recordedCommands`.
- [x] Posturas y prioridades por unidad con comandos deterministas y retícula de foco sobre el objetivo.
- [x] Audio procedural WebAudio (golpes, escuelas de hechizo, curación, escudos, telegráfico, muerte, resultado) con botón de silencio y volumen persistidos.

### Estado del Sprint A

- [x] Pestañas del panel lateral (`Resumen / Unidades / Registro`) y preferencias de resumen (filtro y orden) persistidas.
- [x] Overheal y escudos absorbidos por jugador y por habilidad en el motor, el resumen y los tests.
- [x] Barras comparativas de daño/curación/recibido por jugador y definiciones de DPS/HPS/DTPS.
- [x] Cámara: flechas, doble clic para centrar y minimapa clicable con polígono de encuadre.
- [x] Código de build `AZR1.` con copiar/importar y validación T7.
- [x] Builds comunitarias de Albion Builds · Muspelmheim importadas, filtrables y referenciadas con enlace.

Cada sprint debería cerrarse con pruebas unitarias nuevas, `npm run validate`, `npm run sim:check`, E2E sin errores de consola, actualización de `CHANGELOG.md`/manual y nueva release con tag `vX.Y.Z`.
