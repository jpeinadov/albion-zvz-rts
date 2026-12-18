# Protocolo PvP online (relay + lockstep)

## Resumen

- Transporte: WebSocket JSON (`/ws`) en el mismo servidor que sirve la app (`node server/index.mjs --serve`) o en el puerto 8877 en desarrollo.
- El servidor mantiene salas privadas de 2 jugadores, valida los equipos contra el dataset T7, reparte la semilla y retransmite tramas. **No ejecuta el combate**.
- Ambos clientes construyen el mismo `World` determinista. En tiempo real avanzan en turnos lockstep de 100 ms (2 ticks de 50 ms); en por turnos avanzan cuando ambos jugadores envían sus órdenes y resuelven 40 ticks (2,0 s).

## Mensajes cliente → servidor

| `type` | Campos | Descripción |
| --- | --- | --- |
| `create` | `mode`, `mapId`, `rhythm`, `name`, `team` | Crea sala; el emisor es el lado 0 (Azul). `rhythm` es `realtime` o `turns`. `team` debe ser válido para el modo. |
| `join` | `code`, `name`, `team` | Entra como lado 1 (Rojo) si la sala existe, no está llena ni iniciada. |
| `config` | `mode`, `mapId`, `rhythm` | Solo anfitrión, antes de iniciar. Reinicia `ready` y descarta equipos de tamaño incompatible. |
| `setTeam` | `team` | Guarda el equipo del lado emisor; valida tamaño, objetos, armas a dos manos y habilidades. Pone `ready=false` en ese lado. |
| `ready` | `ready` | Marca/desmarca listo. Si ambos están listos, ambos tienen equipo y hay 2 jugadores, el servidor inicia. |
| `frame` | `turn`, `commands[]` | Trama del emisor para ese turno/ronda; el servidor la reenvía al otro jugador con `from`. |
| `leave` | — | Sale de la sala; el rival recibe `opponentLeft`. |
| `ping` | — | Responde `pong`. |

## Mensajes servidor → cliente

| `type` | Campos | Descripción |
| --- | --- | --- |
| `room` | `room`, `side`, `code` | Estado de la sala. `room`: `{code, mode, mapId, rhythm, hostName, guestName, joined, ready[2], hasTeams[2]}`. `side` es siempre el lado del destinatario. |
| `start` | `seed`, `mode`, `mapId`, `rhythm`, `teams[A,B]`, `names[A,B]`, `yourSide` | Comienza la partida en el ritmo acordado (`realtime` o `turns`). Mismo `seed`, modo, mapa y equipos para ambos; `yourSide` es 0 o 1. |
| `frame` | `turn`, `commands`, `from` | Trama reenviada del rival. |
| `error` | `message` | Error de validación o protocolo. |
| `opponentLeft` | — | El rival salió o se desconectó. |

## Ciclo de vida de una partida

1. **Sala**: el anfitrión crea (con ritmo `realtime` o `turns`), comparte el código; el invitado se une. La UI usa `side` del servidor para saber qué equipo edita cada uno.
2. **Equipos**: cada cliente envía `setTeam` con su composición de `MODE_SIZES[mode]` builds. El servidor la valida con el dataset compilado (`validateBuild`).
3. **Listo**: cuando ambos tienen equipo guardado y marcados como listos, el servidor genera `seed = Math.random()*2^32` y envía `start` con el ritmo y los equipos.
4. **Inicio**: cada cliente crea `World({mode, mapId, seed, teams, maxDuration: 300})`; las diferencias de reloj no afectan mientras ambos esperen tramas.

### Tiempo real (`rhythm = realtime`)

- `LockstepSession`:
  - Al inicio y tras avanzar un turno, cada cliente emite su trama del turno actual con los comandos locales acumulados (o vacía) y la registra como local.
  - El bucle `requestAnimationFrame` solo avanza si ha pasado el intervalo de turno (≈95–100 ms) y existen trama local y remota para el turno actual.
  - Se aplican primero los comandos del lado 0 (Azul) y luego los del lado 1 (Rojo), ambos con `tick = turn` y `player = side`; después se ejecutan dos `world.step(0.05)` (0,1 s de simulación).
  - El servidor no reenvía la trama al emisor; cada cliente conserva su copia local.

### Por turnos (`rhythm = turns`)

- `TurnLockstepSession` no tiene reloj automático:
  - Al planificar, cada cliente acumula órdenes en local (sin tocar `World`) y las muestra en el mapa y en la lista de órdenes.
  - Al pulsar **Finalizar turno**, `submitLocal(commands)` marca `sent=true`, normaliza `tick = round` y `player = side`, envía `{type:'frame', turn, commands}` y espera.
  - Si el rival ya envió su trama, queda almacenada en `remoteCommands`; en cuanto están las dos, ambos clientes:
    1. aplican los comandos locales del lado emisor (que pueden ser Azul o Rojo según `yourSide`),
    2. aplican los del rival,
    3. ejecutan 40 pasos de 0,05 s con el mundo activo (todos los equipos),
    4. incrementan la ronda y limpian `sent`, `localCommands` y `remoteCommands`.
  - El servidor reenvía la trama del rival con `from`, pero cada cliente usa la copia local de su propia trama, por lo que ambos tienen exactamente las mismas órdenes en el mismo orden.
  - La UI consulta `getState()` para mostrar «Planificando», «Esperando al rival…», «Resolviendo…» o «Rival listo».
- Al no existir temporizadores dependientes del reloj, no hay riesgo de desincronización por latencia: si un jugador no pulsa Finalizar turno, el otro espera indefinidamente (o sale de la sala).

### Fin de partida

- `World` marca `result` cuando un equipo se queda sin unidades o al agotarse el tiempo (300 s de simulación). Ambos clientes deben alcanzar el mismo resultado en la misma ronda/turno.
- **Tiempo real**: dos ticks por turno lockstep; **Por turnos**: 40 ticks por ronda.

## Determinismo

- El motor no usa `Math.random`, `Date.now`, ni orden de iteración no determinista en `World.step`/`applyCommand`; la aleatoriedad (pasivas con probabilidad) usa `Rng` mulberry32 sembrado con `seed`.
- Los comandos de cada turno se aplican en orden fijo: Azul (0) y después Rojo (1). Dentro de un comando, `unitIds` se procesan en el orden recibido.
- La UI no escribe estado en `World` excepto a través de comandos (`applyCommand`) y de `castAbility` para la IA en modo local (no aplica en online).
- En online ambos jugadores pueden enviar cualquier comando; `applyCommand` filtra unidades por `player`, de modo que un cliente no puede mover unidades del rival.

## Limitaciones y robustez

- Sin reconexión: `opponentLeft` o cierre del socket termina la partida y devuelve al menú.
- El relay no incluye autenticación, emparejamiento, chat, persistencia ni límites de tasa avanzados; para producción multijugador real convendría añadir rate limiting y TLS (`wss`).
- Si un cliente se atrasa más de 100 ms, el turno espera; la simulación se ralentiza pero no se desincroniza. No hay búfer de entrada de varios turnos.
- El tamaño de cada trama se limita a 200 comandos en el servidor.

## Prueba E2E

`scripts/e2e-online.mjs` prueba el flujo online en tiempo real con dos navegadores. `scripts/e2e-turns.mjs` prueba el manual, la batalla de ejemplo por turnos y una sala PvP por turnos comprobando que ambos clientes resuelven la ronda 1 y pasan al turno 2 sincronizados. Se ejecutan con el servidor de producción levantado:

```bash
npm run build
npm start &
npm run e2e:online
npm run e2e:turns
```

Requiere Google Chrome en macOS; se puede sobreescribir con la variable de entorno `CHROME_PATH` si se adapta el script.
