# Pruebas automáticas de batallas y balance

El proyecto incluye un programa de simulación automática que ejecuta decenas de batallas IA vs IA con semillas deterministas para comprobar que el motor funciona sin errores y observar el balance de las composiciones, los jefes PvE y el modo por turnos.

## Cómo ejecutarlo

### En la aplicación
- Botón **Pruebas automáticas** en la portada y en la sala de preparación.
- **Rápida**: 3 enfrentamientos PvP (5v5/10v10/20v20 en Paso de las Tierras Altas, 1 semilla, 60 s), 8 jefes × 20vBoss/10vBoss (1 batalla, 60 s) y 2 batallas por turnos (5v5 y 20vBoss, 45 s): 24 batallas en ~1 s.
- **Estándar**: 2 semillas, 120 s PvP, jefes 20v/10v/5v con 90 s y turnos de 60 s.
- Resultados: tabla por enfrentamiento (batallas, victorias A/B/empates, % de victorias de A, duración media, daño y curación medios, avisos y errores), resumen global y botones para descargar JSON o informe de texto.
- **Auditoría de jefes**: en el mismo modal, el modo **Jefes (1 semilla · 120 s)** + **Auditar jefes** simula los 8 jefes en 5vBoss, 10vBoss y 20vBoss con el equipo recomendado y el autopiloto táctico; muestra victorias del jugador (eliminando al jefe), victorias del jefe, timeouts, vida restante del jefe, duración y estado (Equilibrado / Demasiado difícil / Demasiado fácil / Timeouts excesivos). También descarga JSON y texto.

### Por consola
```bash
npm run sim            # batería por defecto
npm run sim:quick      # atajo --quick
npm run sim:check      # 1 batalla por enfrentamiento, 45 s, jefes 20/5, turnos, --strict (CI)
npm run sim:full       # 5 semillas, 5 mapas, jefes 1/5/10/20, 2 batallas por turnos, --strict
npm run sim:boss       # auditoría de jefes: 5 semillas por jefe y tamaño, 240 s, autopiloto
npm run sim:boss:quick # atajo de auditoría: 1 semilla, 120 s, jefes 5v/20v
npm run sim:boss:check # auditoría de jefes con --strict (falla si hay encuentros fuera de la banda objetivo)
node scripts/boss-balance.mjs --help
```
El script `scripts/balance.mjs` carga `src/engine/balance.ts` mediante el servidor SSR de Vite (no requiere compilar ni dependencias extra) y termina con código 0 si no hay errores, 1 si hay errores (o avisos con `--strict`) y 2 ante argumentos inválidos.

## Opciones de `scripts/balance.mjs`

| Opción | Defecto | Descripción |
| --- | --- | --- |
| `--battles N` | 3 | Batallas por enfrentamiento PvP (semillas distintas alternando lados A/B) |
| `--bossBattles N` | 1 | Batallas por jefe y tamaño de equipo |
| `--pvpDuration S` | 150 | Duración máxima de cada batalla PvP |
| `--bossDuration S` | 120 | Duración máxima de cada encuentro contra jefe |
| `--modes LISTA` | `5v5,10v10,20v20` | Modos PvP a probar |
| `--maps LISTA\|all` | `highland-crossing` | Mapas PvP (`highland-crossing`, `sunken-ruins`, `bronze-gate`, `crystal-gorge`, `ashen-causeway`) |
| `--bossSizes LISTA` | `20,10` | Tamaños de equipo jugador contra jefes (`1,5,10,20`) |
| `--bosses LISTA\|all` | `all` | IDs de jefes: `azaryon`, `construct`, `captain`, `war-chief`, `morgana-knight`, `basilisk`, `bedivere`, `archmage` |
| `--turns` | desactivado | Incluye rondas WEGO (PvP 5v5 + 20vBoss contra Constructor o el primer jefe elegido) |
| `--turnBattles N` | 1 | Batallas por enfrentamiento por turnos |
| `--turnDuration S` | 120 | Duración máxima de las batallas por turnos |
| `--pvpTelegraph both\|b\|none` | `both` | Equipos con zona de aviso en PvP (`both` ambos, `b` solo Rojo/IA, `none` ninguno) |
| `--minDelay S` | 1.0 | Tiempo mínimo de aviso de las zonas telegrafiadas |
| `--seed N` | 20261217 | Semilla base determinista (semillas derivadas: `base + matchup·100003 + i·7919`) |
| `--json RUTA` | — | Guarda el informe completo en JSON |
| `--jsonOnly` | — | Imprime solo el JSON (sin tabla) |
| `--strict` | — | Código de salida 1 también si hay avisos |
| `--quick` | — | Atajo de batería rápida (24 batallas, incluye turnos y jefes 20/5) |

## Auditoría de balance contra jefes (`npm run sim:boss`)

`scripts/boss-balance.mjs` usa `runBossBalanceAudit()` de `src/engine/balance.ts` para responder de forma reproducible a «¿están equilibrados los encuentros contra jefes?». A diferencia de la batería general (que usa la IA clásica y 120 s), la auditoría de jefes usa por defecto:

- el **autopiloto táctico** (`AutopilotController`) para el equipo jugador, igual que la experiencia por defecto de la interfaz;
- el **equipo recomendado** para cada tamaño (`bossPresetTeam`: 1 DPS de fuego en 1vBoss y plantilla ZvZ en 5/10/20);
- **semillas deterministas** (`20261217 + enfrentamiento·100003 + 50000 + i·7919`) y 5 batallas por jefe y tamaño por defecto;
- hasta **240 s** por encuentro (la interfaz permite hasta 300 s).

Cada batalla se clasifica sin ambigüedad:

- **victoria del jugador**: eliminación del jefe (`reason: elimination`, ganador Azul), no un timeout;
- **victoria del jefe**: eliminación del equipo jugador;
- **timeout**: se agota la duración con el jefe vivo (aunque el motor desempate por salud o unidades vivas, aquí cuenta como timeout);
- **empate**: sin ganador.

La banda objetivo por defecto se considera **equilibrada** cuando el jugador gana entre **30 % y 70 %** de las batallas eliminando al jefe y los timeouts son **≤ 30 %**. Si no, el encuentro se marca como `Demasiado difícil`, `Demasiado fácil`, `Timeouts excesivos` o `Inválido` (si hubo errores de simulación). `--strict` (o `npm run sim:boss:check`) devuelve código 1 cuando algún encuentro queda fuera de la banda; sin `--strict` devuelve 0 salvo errores de simulación. La salida es determinista para la misma configuración y semilla.

### Opciones de `scripts/boss-balance.mjs`

| Opción | Defecto | Descripción |
| --- | --- | --- |
| `--battles N` | 5 | Batallas por jefe y tamaño (semillas derivadas) |
| `--duration S` | 240 | Duración máxima de cada encuentro en segundos |
| `--bossSizes LISTA` | `1,5,10,20` | Tamaños del equipo jugador |
| `--bosses LISTA\|all` | `all` | IDs de jefes (`azaryon`, `construct`, `captain`, `war-chief`, `morgana-knight`, `basilisk`, `bedivere`, `archmage`) |
| `--map ID` | `highland-crossing` | Mapa del encuentro |
| `--controller MODO` | `autopilot` | `autopilot` (experiencia por defecto) o `ai` (IA clásica) |
| `--minWin N` / `--maxWin N` | 30 / 70 | Banda objetivo de % de victorias del jugador |
| `--maxTimeout N` | 30 | % máximo de timeouts |
| `--seed N` | 20261217 | Semilla base determinista |
| `--json RUTA` / `--jsonOnly` | — | Guarda o imprime solo el informe JSON |
| `--quick` | — | Atajo: 1 batalla, 120 s, jefes 5v y 20v |
| `--strict` | — | Sale con código 1 si algún encuentro queda fuera de la banda |

### Resultado de la auditoría inicial (v0.8.0 → v0.9.0)

Con la configuración por defecto (`npm run sim:boss`: 8 jefes × 4 tamaños × 5 semillas = 160 batallas en ~11 s):

| Métrica | Valor |
| --- | ---: |
| Encuentros equilibrados | **0 / 32** |
| Demasiado difíciles | 31 |
| Demasiado fáciles | 1 (10vBoss · Constructor avaloniano, 5/5 victorias) |
| Victorias del jugador (eliminando al jefe) | 5 / 160 |
| Victorias del jefe | 140 / 160 |
| Timeouts con el jefe vivo | 15 / 160 |

Conclusión: **los encuentros contra jefes no están equilibrados todavía**. Solo el Constructor en 10vBoss gana de forma consistente y varios jefes (Azaryon, Caballero de Morgana, Archimaga, Basilisco) eliminan al equipo en pocos segundos en todos los tamaños, mientras otros (Sir Bedivere, Jefe de guerra en 20vBoss) agotan el tiempo con el jefe aún vivo. El proceso deja estos casos marcados para iterar escalas, composiciones o IA; las **batallas de ejemplo contra jefes** de la portada aplican una escala de ejemplo declarada en la tarjeta (×0,6/×0,8, ×0,35/×0,25 y ×0,6/×0,7) y están verificadas como jugables en `tests/boss-examples.test.ts`.

Para reevaluar tras un ajuste: `npm run sim:boss` y, cuando todo quede dentro de la banda, `npm run sim:boss:check` (o `--strict` en CI). Usa `--json informe.json` para guardar la evidencia antes/después.

## Qué simula cada enfrentamiento

- **PvP (`kind: pvp`)**: plantilla ZvZ A de `presets.ts` contra plantilla B (5v5, 10v10 o 20v20 con IA normal en ambos bandos). Para cada semilla se alterna el lado (A en Azul y B en Rojo, luego al revés) y las victorias/daño/curación se agregan por composición A/B, no por lado. Las zonas de aviso se configuran según `--pvpTelegraph` (por defecto ambos bandos, como en PvP online).
- **Jefes (`kind: boss`)**: plantilla del jugador para el tamaño (`bossPresetTeam`: DPS de fuego en 1vBoss y plantilla ZvZ en 5/10/20) controlada por IA normal contra el jefe controlado por `BossAIController`, con el escalado de HP/daño de `BOSS_SCALES`. Las zonas de aviso se activan para el equipo del jefe (Rojo). En la tabla A = equipo jugador y B = jefe.
- **Turnos (`kind: turn`, con `--turns`)**: ronda WEGO completa sobre el mundo congelado: ambos planificadores (`AIController planTurn` y `BossAIController planTurn`) proponen como máximo una orden por unidad, se aplican las de ambos bandos, se llama a `World.beginTurnResolution()`, se ejecutan 40 ticks de 0,05 s y se cierra con `endTurnResolution()`. Se prueba PvP 5v5 A vs B y 20vBoss contra un jefe (Constructor por defecto).

## Validaciones automáticas por batalla

Cada informe individual (`runBattleTest`) incluye `ok`, `errors` y `warnings`:

- La batalla debe terminar dentro del límite de simulación (eliminación o tiempo agotado) y tener `result` (ganador 0/1 o empate, motivo, marcador).
- Tiempo, duración, salud, posiciones, daño/curación y contadores deben ser finitos y no negativos; la salud nunca es negativa y el daño acumulado nunca es negativo.
- La duración no puede superar `maxDuration + 0,25 s`.
- En turnos: la planificación no debe mutar `world.time` ni `world.version`; no puede haber dos órdenes para la misma unidad en un bando (`duplicateTurnUnits`); ninguna unidad puede superar `turnCasts > 1` durante la ventana del turno. Los errores se anotan con el número de turno.
- Aviso de balance: si tras ≥ 10 s ningún equipo infligió daño (y no es un jefe sin autoataque), se registra un aviso.
- También se registran métricas útiles para el balance: daño/curación/daño recibido por bando, vivos al final, número de órdenes, lanzamientos, zonas de aviso creadas (`telegraphs`), máximo simultáneo (`maxTelegraphs`) y turnos simulados.

El informe de batería (`runBalanceSuite`) agrega por enfrentamiento: batallas, victorias A/B/empates, `% A`, duración media, daño/curación/vivos medios por composición, media de zonas de aviso, errores y avisos; y totales globales. `ok` es `true` si no hay errores. La salida es determinista para la misma configuración y semilla (`tests/balance.test.ts` lo comprueba).

## Ejemplo de salida (`npm run sim:quick`)

```text
Simulación automática de batallas — Albion ZvZ RTS
Batería: completo (PvP + jefes + turnos) · 24 batallas en 0.92 s · OK

Encuentro                                   Bat  A  B  E   %A    Dur(s)  Daño A/B Err Av
----------------------------------------------------------------------------------------------------
5v5 · highland-crossing · Plantilla A vs B  2    1  1  0  50 %   60.1    22642.5 / 27619 0   0
...
8vBoss · ...                                1    0  1  0  0 %    27.4    1959 / 20666   0   0
Por turnos · 5v5 · highland-crossing · Pl…  1    0  1  0  0 %    45.1    18923 / 18629 0   0

Totales: 24 batallas · A 12 · B 12 · empates 0 · errores 0 · avisos 0
```

## Uso en CI y para ajustar balance

- `npm run validate` ya ejecuta `tests/balance.test.ts` (batería mixta pequeña, determinismo, PvP/jefe individual y turnos).
- `npm run sim:check` es la comprobación rápida de funcionamiento en CI (sale con error si hay errores o avisos).
- Para estudiar balance: `npm run sim:full` o `node scripts/balance.mjs --battles 10 --maps all --bossSizes 1,5,10,20 --bossBattles 3 --pvpDuration 180 --bossDuration 180 --turns --turnBattles 3 --json balance.json`. Compara `% A`, duración media, daño y curación entre variantes; edita `presets.ts` o los jefes y repite con la misma `--seed`.
- La implementación está en `src/engine/balance.ts` (motor y formateo), `scripts/balance.mjs` (CLI) y `src/ui/BalanceModal.tsx` (interfaz).
