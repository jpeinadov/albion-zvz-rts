# Ejemplos de configuración del autopiloto

- [`autopilot-profiles.json`](autopilot-profiles.json): seis perfiles personalizados completos que corresponden a las recetas de [`../AUTOPILOT.md`](../AUTOPILOT.md#7-recetas-de-configuración):
  - `Tanque iniciador`
  - `Sanador de escuadrón`
  - `Hostigador` (DPS a distancia kiter)
  - `Asesino de sanadores` (DPS melee con peeling)
  - `Escolta de sanadores` (soporte)
  - `Tanque con espera` (regla temporal de 10 s y foco final a los 60 s)

## Cómo usarlos

El archivo es una **referencia del esquema** y de valores válidos; actualmente la interfaz no tiene un botón para importar JSON de perfiles. Para aplicar uno en el juego:

1. Abre la sala de preparación y pulsa **Perfiles** en la cabecera de uno de tus equipos.
2. Selecciona un perfil integrado parecido y pulsa **Duplicar como personalizado** (o **Nuevo**).
3. Copia el nombre, los campos básicos y las reglas del ejemplo en el editor.
4. Pulsa **Guardar cambios** y asígnalo a la ranura con el selector de perfil de la tarjeta.
5. Guarda el equipo si quieres conservar el perfil junto con la composición; los replays también incluyen una instantánea del perfil.

## Esquema y validación

- El objeto de cada perfil sigue `BehaviorProfile` (`src/engine/behavior.ts`): `id`, `name`, `description`, `builtin`, `role`, `stance`, `priority`, `positioning`, `useAbilities`, `abilityKeys`, `minEnemiesForAoe`, `kiteRangePct`, `retreatHpPct`, `potionHpPct`, `healThresholdPct`, `healCriticalPct`, `dodgeTelegraphs` y `rules`.
- Cada perfil de ejemplo lleva `builtin: false` e id `custom:…`.
- Cada regla tiene `id`, `label`, `enabled`, `condition` (`metric`, `op`, `value` y `range` opcional para métricas de rango) y `action` (solo los campos que sobrescribe).
- La suite de tests (`tests/autopilot.test.ts`) lee este archivo y valida que todos los perfiles pasan `sanitizeBehaviorProfile` y `validateBehaviorProfile`, de modo que los ejemplos no quedan desactualizados respecto al motor.

Para la referencia completa de campos, condiciones, acciones y recetas paso a paso, consulta [`../AUTOPILOT.md`](../AUTOPILOT.md).
