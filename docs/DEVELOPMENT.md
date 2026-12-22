# Guía de desarrollo y mantenimiento

Documentación técnica de Albion ZvZ RTS: cómo arrancarlo en desarrollo, estructura del proyecto, arquitectura, datos, pruebas, compilación y límites conocidos. Para jugar o configurar el autopiloto, consulta [`MANUAL.md`](MANUAL.md) y [`AUTOPILOT.md`](AUTOPILOT.md).

## 1. Requisitos y arranque

- Node.js 20 o superior (probado con Node 26) y npm.
- Navegador de escritorio con teclado y ratón para usar la interfaz.
- Google Chrome para las pruebas E2E locales (ruta configurable con `CHROME_PATH`).

```bash
npm install
npm run dev:full      # Vite en http://127.0.0.1:5173 + relay WebSocket en ws://127.0.0.1:8877/ws
```

Por separado:

```bash
npm run dev           # solo interfaz (sin salas online)
npm run dev:server    # solo relay WebSocket
```

Producción local:

```bash
npm run build
npm start             # http://127.0.0.1:8877 (estáticos de dist/ + WebSocket en /ws)
```

## 2. Scripts disponibles

| Script | Qué hace |
| --- | --- |
| `npm run dev` / `dev:full` | Desarrollo de la interfaz / interfaz + relay online |
| `npm run build` / `npm start` | Build de TypeScript + Vite / servidor de producción con estáticos y WS |
| `npm run data:sync` | Descarga `items.json`, `spells.json`, `localization.json`, `gamedata.json`, `mobs.json` y `transformations.json` del commit actual de `ao-bin-dumps` y actualiza `data/lock.json` |
| `npm run data:build` | Compila el dataset T7 (`data/generated/albion.json`: objetos, jefes, transformaciones y hechizos) y el informe de soporte |
| `npm run data:update` | `data:sync` + `data:build` |
| `npm run data:check` | Verifica el dataset contra `data/lock.json` y sus invariantes (jefes, iconos locales, cambiaformas y 266 builds comunitarias adaptadas) |
| `npm run builds:import` / `builds:refresh` | Importa/actualiza las builds de `xescugc/albion-builds` fijadas en `data/albion-builds.lock.json` / al último commit de `main` y regenera `data/generated/community-builds.json` |
| `npm test` | 160 tests (fórmulas, builds, combate, determinismo, turnos, jefes y fases, mecánicas, telegráfico, objetivo/casteo/canalización, tiempos, cámara 2.5D, resumen, códigos de build, builds comunitarias, pathfinding/formación, cola de órdenes, posturas/prioridades, audio procedural, línea de tiempo/heatmap, mapas y objetivos, comparador estadístico, autopiloto/perfiles/reglas/online/ejemplos documentados, escuadrones/anclas/kiteo por cooldowns, auditoría de habilidades, ejemplos y auditoría de jefes, QoL y batería de balance) |
| `npm run sim` / `sim:quick` / `sim:check` / `sim:full` | Baterías automáticas de batallas y balance (ver [`BALANCE.md`](BALANCE.md)) |
| `npm run sim:boss` / `sim:boss:quick` / `sim:boss:check` | Auditoría reproducible de equilibrio de jefes (8 jefes × tamaños, autopiloto, banda 30–70 % victorias / ≤30 % timeouts; ver [`BALANCE.md`](BALANCE.md)) |
| `npm run validate` | `data:check` + typecheck + tests + build (lo que ejecuta CI) |
| `npm run release:local` / `release:all` | Build + empaqueta el target anfitrión / todos los targets en `release/` con runtime Node incluido |
| `npm run release:package` | Empaqueta sin rebuild (`-- --target <os-arch>` o `--all`) |
| `VITE_BASE=./ VITE_STATIC_DEMO=1 npm run build` | Build relativo para la demo estática de GitHub Pages (sin PvP online) |
| `npm run e2e:local` / `e2e:online` / `e2e:turns` / `e2e:features` | Pruebas E2E con Chrome + `puppeteer-core` contra un servidor de producción en `:8877` (o `E2E_URL`) |

## 3. Estructura del proyecto

```
scripts/            sync-data.mjs, build-data.mjs, check-data.mjs, import-albion-builds.mjs,
                    balance.mjs, boss-balance.mjs, dev.mjs, package-release.mjs, e2e-*.mjs
docs/               README.md, MANUAL.md, AUTOPILOT.md, DEVELOPMENT.md, FIDELITY.md,
                    BALANCE.md, DATA_PIPELINE.md, PVP_PROTOCOL.md, PUBLISHING.md, ROADMAP.md,
                    examples/autopilot-profiles.json, examples/squads-example.json
.github/            workflows/ci.yml (push/PR), release.yml (tags v* → releases multi-SO),
                    pages.yml (demo estática en GitHub Pages)
data/               lock.json, albion-builds.lock.json, raw/ (ignorado), generated/
                    albion.json + community-builds.json + build-report.json
public/bosses/      retratos locales de los 8 jefes T8
server/             relay WebSocket + servidor estático de producción (--serve [--open])
src/data/           tipos y acceso al dataset (items, spells, rules, bosses, transformations)
                    y builds comunitarias (community.ts)
src/engine/         núcleo determinista: stats, builds, buildShare, presets, spellmath,
                    world, navigation (A*), turnPlanning, ai, autopilot (controlador táctico),
                    behavior (perfiles/reglas), squad (escuadrones/anclas/kiteo), exampleBattles,
                    bossai, bosses (fases), balance (batería + auditoría de jefes), storage, compare
                    (estadístico), report, maps
src/net/            NetClient (salas) y LockstepSession / TurnLockstepSession
src/ui/             MainMenu, TeamBuilder, BuildEditor, CommunityBuildsModal, BuildCodeModal,
                    BehaviorProfilesModal, BossPicker, CompareModal, BalanceModal, ReplayModal,
                    LibraryModals, NetLobby, BattleScreen, BattleCanvas, BattleMinimap,
                    BattleSummaryPanel, TimelineCharts, exportImage, SfxControls, audio,
                    camera (proyección 2.5D), fx (efectos procedurales), ResultPanel, ManualModal
tests/              builds, buildshare, community, rules, simulation, turns, maps, bosses,
                    mechanics, telegraph, targeting-casting, timings, camera, summary,
                    sprintB, sprintC, autopilot, squad, abilities-audit, boss-examples, qol,
                    balance (vitest)
```

Separación clave: **el motor (`src/engine`) no depende de React**. `World` recibe una configuración inicial y comandos; el render y la red leen su estado. La IA clásica, el autopiloto y el jugador emiten los mismos comandos deterministas.

## 4. Arquitectura del motor y determinismo

- **`World`** (`src/engine/world.ts`): simulación determinista en ticks de 0,05 s. Contiene unidades, estado, habilidades, estados activos, proyectiles, efectos, línea de tiempo, mapa de calor, objetivo y resultado. No usa relojes reales ni aleatoriedad fuera de la semilla (`Rng`).
- **Comandos**: `move`, `attack`, `attackMove`, `cast`, `stop`, `hold`, `stance`, `priority` y `behavior`. Todos pasan por `World.applyCommand` y se registran en `recordedCommands` (salvo límite de seguridad de 20 000). Los replays reaplican esas órdenes en su tick exacto.
- **Combate**: fórmulas de `stats.ts`/`spellmath.ts`/`world.ts` a partir del dataset T7; el intérprete de hechizos ejecuta nodos del cliente (daño, curación, escudos, CC, buffs/debuffs, DoT/HoT, combos `multispell`, eventos activos, cambiaformas, telegráficos, enlaces, resurrección, etc.). Detalle y aproximaciones en [`FIDELITY.md`](FIDELITY.md).
- **IA clásica** (`ai.ts`): controlador de equipo por heurísticas (objetivos, curación, habilidades, kiteo). Se usa en la batería de balance y en el tutorial; en partidas locales normales el rival usa el autopiloto táctico.
- **Autopiloto táctico** (`autopilot.ts` + `behavior.ts`): controlador por unidad para unidades en modo Auto; perfiles integrados/personalizados, evaluación de reglas avanzadas, esquiva de telegráficos, poción, curación, habilidades y movimiento. Emite comandos normales y `behavior`; nunca usa información oculta. Guía completa en [`AUTOPILOT.md`](AUTOPILOT.md).
- **Escuadrones y anclas** (`squad.ts` + `World` + `autopilot.ts`): cada ranura tiene `squadId` (`1`–`4`) y `anchor` (`none`/`squad`/`unit`/`point` con radio). Cada escuadrón tiene centro, líder, `hpPct` (vida agregada para el HUD), `readyPct` (habilidades clave `coreKeys` listas) y `groupedPct` (unidades dentro del radio de reagrupamiento). `World.updateSquadTactics()` es un director determinista que cambia el estado compartido `engage`/`regroup` por escuadrón según `retreatBelowPct`, `engageAbovePct`, `regroupPct` y `maxRetreatSec`; al entrar en `regroup` fija una sola vez `rallyPoint` a 1,5–3,5 m detrás del centro (dirección opuesta al enemigo) y registra eventos `squad`. El autopiloto repliega a todo el escuadrón hacia ese punto fijo (sin lanzar habilidades y en `hold` al llegar) o vuelve al ancla si sale de su radio. Configuración (`squads`) y anclas viajan en equipos, replays, comparador y salas online; UI en `TeamBuilder`/`SquadConfigModal`/`BattleScreen` (barra superior con escuadrones azules a la izquierda y rojos a la derecha).
- **Modos de juego**: local tiempo real (pausa/2×), local por turnos WEGO (40 ticks = 2,0 s; una acción por unidad y turno; las unidades Auto reciben un plan de turno mediante `autopilotTurnCommands`), PvP online (lockstep de 100 ms en tiempo real; WEGO en turnos) y PvE contra jefes (`BossAIController` + `world.ts`).
- **Objetivos**: eliminación clásica, Captura de puntos y Reliquia; estado determinista en `World`, visible en HUD, resultado, replays y CSV.
- **Red**: `NetClient` gestiona salas por WebSocket; `server/index.mjs` solo valida equipos/comportamientos y retransmite mensajes, sin lógica de combate. En online cada cliente calcula las órdenes de su autopiloto y las envía en su trama/plan; los comportamientos iniciales viajan en el `start`. Protocolo en [`PVP_PROTOCOL.md`](PVP_PROTOCOL.md).
- **Análisis**: `World.timelineSamples` (cada 0,5 s), `timelineEvents`, `heatmapData()`; `report.ts` genera informes CSV/JSON; `compare.ts` calcula medias ± desviación y significancia aproximada. `ui/TimelineCharts.tsx` y `ui/exportImage.ts` dibujan curvas y captura PNG.

## 5. Datos T7 y actualización

- Fuente: [`ao-data/ao-bin-dumps`](https://github.com/ao-data/ao-bin-dumps). El commit exacto y los hashes SHA-256 están en `data/lock.json`.
- Dataset compilado: `data/generated/albion.json` (~2,6 MB) + `data/generated/build-report.json`. Los crudos (`data/raw/`, ~140-150 MB) están ignorados por git.
- Builds comunitarias: conector `scripts/import-albion-builds.mjs` fijado en `data/albion-builds.lock.json`; salida en `data/generated/community-builds.json`. Detalle en [`DATA_PIPELINE.md`](DATA_PIPELINE.md).
- Actualizar datos:

```bash
npm run data:update   # sync + build
npm run validate
```

`data:check` valida objetos T7, referencias de hechizos, cobertura de soporte, jefes e iconos locales y las 266 builds comunitarias.

## 6. Pruebas y validación

### Unitarias / simulación

```bash
npm test              # 160 tests en 22 archivos
npx vitest run tests/autopilot.test.ts
```

Cubren fórmulas, builds, validación del dataset, combate, determinismo, turnos, jefes y fases, mecánicas avanzadas, telegráficos, tipos de objetivo/casteo/canalización, tiempos, cámara 2.5D, resumen DPS/HPS/DTPS/overheal/escudos, códigos de build, builds comunitarias, pathfinding/formación, cola de órdenes, posturas/prioridades, audio procedural, línea de tiempo/heatmap, mapas y objetivos, comparador estadístico, autopiloto (perfiles, reglas avanzadas, determinismo, turnos, online, guardado, replays, comparador y ejemplos JSON documentados) y escuadrones (normalización, comandos de ancla/escuadrón, reservas de ancla, métricas de cooldowns/ancla, ciclo coordinado, ejemplo 20v20 determinista, guardado en equipos/replays/online y validación de `docs/examples/squads-example.json`).

### Batería de batallas y balance

```bash
npm run sim           # batería por defecto
npm run sim:quick     # ~24 batallas en ~1 s
npm run sim:check     # versión estricta para CI (21 batallas, 0 errores/avisos)
npm run sim:full      # 5 semillas, 5 mapas, jefes 1/5/10/20, turnos, --strict
npm run sim -- --help
```

Detalle de opciones y salida en [`BALANCE.md`](BALANCE.md). La batería usa la IA clásica (`AIController`) para medir balance; el comparador A/B de la interfaz usa el autopiloto configurable.

### Validación completa y build

```bash
npm run validate      # data:check + typecheck + 160 tests + build
```

### E2E con Chrome real

Arranca antes el servidor de producción:

```bash
npm run build
npm start &           # o: node server/index.mjs --serve (puerto 8877)
npm run e2e:local     # menú → lobby → batalla local
npm run e2e:features  # biblioteca, comunidades, plantillas, comparador, autopiloto/perfiles, jefes, iconos, grupos, feedback, objetivos, timeline/heatmap y replays
npm run e2e:turns     # manual + tutorial por turnos + PvP online por turnos
npm run e2e:online    # dos pestañas reales jugando PvP online
```

`e2e:features` comprueba además que el autopiloto está activo por defecto, el cambio Auto/Manual, el editor de perfiles con reglas avanzadas guardadas con el equipo, el cambio de perfil en caliente, el atajo `G`, los selectores de Escuadrón/Ancla, el editor de escuadrones con ciclo de kiteo, el ejemplo 20v20 guiado (HUD de escuadrones, retirada/reagrupamiento y cambio de ancla en caliente). Usa `CHROME_PATH` si Chrome no está en la ruta por defecto de macOS; en Linux/CI suele ser `/usr/bin/google-chrome`.

### CI y releases

- `.github/workflows/ci.yml`: `npm ci`, `npm run validate` y `npm run sim:check` en push a `main` y PR; sube `dist/` como artefacto.
- `.github/workflows/pages.yml`: válida, compila con `VITE_BASE=./ VITE_STATIC_DEMO=1` y despliega GitHub Pages.
- `.github/workflows/release.yml`: al subir un tag `v*` empaqueta Windows/Linux/macOS, genera `SHA256SUMS.txt` y publica la GitHub Release.

Flujo completo y empaquetado local en [`PUBLISHING.md`](PUBLISHING.md).

## 7. Límites técnicos y de producto

- Sin monturas de batalla, recolección, islas ni capas de reputación. El contenido PvE son los 8 jefes curados con fases por umbral de vida (70 %/35 %), sin oleadas de esbirros ni condiciones internas de la IA del cliente.
- El **autopiloto táctico** y la IA clásica son capas de automatización propias del simulador: usan solo información visible, son deterministas y no replican la IA interna del cliente.
- La resistencia a CC de los jefes reales es enorme (87 380 o 99 999): el CC apenas les afecta, igual que en el cliente.
- El equilibrio no está ajustado: los datos son T7 reales, pero la IA/autopiloto son heurísticas y el escalado 1vBoss/5vBoss/10vBoss es una adaptación jugable (20vBoss usa HP y daño reales de la ficha T8).
- Algunas habilidades con canalizaciones ligadas al movimiento, auras, invocaciones (`spawnmob`) o cadenas complejas se aproximan (ver cobertura y límites en [`FIDELITY.md`](FIDELITY.md)); ninguna habilidad seleccionable está marcada como «No soportada».
- El PvP online no tiene reconexión ni recuperación de estado; si un cliente se desconecta, la partida termina. El servidor no ejecuta combate.
- Las pruebas E2E no se ejecutan en CI por defecto para no depender de Chrome ni de la API externa de iconos; se ejecutan en local antes de etiquetar una release.
- Los datos de builds comunitarias se redistribuyen adaptados a T7.0; todo el mérito original es de Muspelmheim / `xescugc`.

## 8. Convenciones para cambios

- Mantén el motor (`src/engine`) libre de React y de efectos externos; toda decisión que afecte a la simulación debe entrar por `Command` y quedar registrada para replays.
- Cualquier cambio en el motor debe ir acompañado de tests de determinismo y, si afecta a combate o IA, una pasada de `npm run sim:check`.
- Si cambias datos T7, ejecuta `data:update`, revisa `data/lock.json`, actualiza la documentación de fidelidad y vuelve a validar.
- Antes de publicar una release: `npm run validate`, `npm run sim:check`, los 4 E2E y actualizar `CHANGELOG.md`, versión en `package.json` y documentación afectada.
