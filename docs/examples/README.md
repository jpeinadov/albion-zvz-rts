# Ejemplos de configuración del autopiloto

- [`autopilot-profiles.json`](autopilot-profiles.json): ocho perfiles personalizados completos que corresponden a las recetas de [`../AUTOPILOT.md`](../AUTOPILOT.md#7-recetas-de-configuración) y a los ejemplos de escuadrones y cooldowns:
  - `Tanque iniciador`
  - `Sanador de escuadrón`
  - `Hostigador` (DPS a distancia kiter)
  - `Asesino de sanadores` (DPS melee con peeling)
  - `Escolta de sanadores` (soporte)
  - `Tanque con espera` (regla temporal de 10 s y foco final a los 60 s)
  - `Kiter de escuadrón` (reglas con `selfCoreReadyPct` y `squadReadyPct`)
  - `Tanque anclado al escuadrón` (regla con `anchorDist`)
- [`squads-example.json`](squads-example.json): configuración de la **batalla de ejemplo 20v20 «Kiteo en escuadrones»** (dos escuadrones por bando, ciclo de cooldowns, ancla de cada ranura y líderes). La batalla se carga desde la portada en **Batalla de ejemplo → Ejemplo de kiteo**; este JSON es la referencia para replicar los escuadrones y anclas a mano en la sala con el botón **Escuadrones** y los selectores de cada tarjeta.

## Cómo usarlos

El archivo es una **referencia del esquema** y de valores válidos; actualmente la interfaz no tiene un botón para importar JSON de perfiles. Para aplicar uno en el juego:

1. Abre la sala de preparación y pulsa **Perfiles** en la cabecera de uno de tus equipos.
2. Selecciona un perfil integrado parecido y pulsa **Duplicar como personalizado** (o **Nuevo**).
3. Copia el nombre, los campos básicos y las reglas del ejemplo en el editor.
4. Pulsa **Guardar cambios** y asígnalo a la ranura con el selector de perfil de la tarjeta.
5. Guarda el equipo si quieres conservar el perfil junto con la composición; los replays también incluyen una instantánea del perfil.

## Esquema y validación

- El objeto de cada perfil sigue `BehaviorProfile` (`src/engine/behavior.ts`): `id`, `name`, `description`, `builtin`, `role`, `stance`, `priority`, `positioning`, `useAbilities`, `abilityKeys`, `minEnemiesForAoe`, `kiteRangePct`, `retreatHpPct`, `potionHpPct`, `healThresholdPct`, `healCriticalPct`, `dodgeTelegraphs` y `rules`.
- Cada ranura añade `squadId` (`"1"`–`"4"`) y `anchor` (`{ kind: "none" | "squad" | "unit" | "point", radius, slot?, x?, y? }`); los escuadrones (`SquadConfig`) llevan nombre y `kiteCycle`. Consulta el apartado 11 de [`../AUTOPILOT.md`](../AUTOPILOT.md#11-escuadrones-anclas-y-ciclo-de-kiteo-por-cooldowns).
- Cada perfil de ejemplo lleva `builtin: false` e id `custom:…`.
- Cada regla tiene `id`, `label`, `enabled`, `condition` (`metric`, `op`, `value` y `range` opcional para métricas de rango) y `action` (solo los campos que sobrescribe).
- La suite de tests (`tests/autopilot.test.ts`) lee este archivo y valida que todos los perfiles pasan `sanitizeBehaviorProfile` y `validateBehaviorProfile`, de modo que los ejemplos no quedan desactualizados respecto al motor.

Para la referencia completa de campos, condiciones, acciones y recetas paso a paso, consulta [`../AUTOPILOT.md`](../AUTOPILOT.md).
