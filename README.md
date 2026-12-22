# Albion ZvZ RTS

Simulador táctico de batallas ZvZ de **Albion Online** con datos reales T7.0 de [`ao-bin-dumps`](https://github.com/ao-data/ao-bin-dumps): 5v5, 10v10 y 20v20, encuentros contra los 8 jefes T8 y PvP online determinista. Prueba composiciones, builds y **comportamientos automáticos por unidad** antes de entrar al campo de batalla.

**Enlaces rápidos:** [Demo en GitHub Pages](https://jpeinadov.github.io/albion-zvz-rts/) · [Descargas / Releases](https://github.com/jpeinadov/albion-zvz-rts/releases) · [Manual de usuario](docs/MANUAL.md) · [Guía del autopiloto](docs/AUTOPILOT.md) · [Historial de cambios](CHANGELOG.md)

**Última release:** [`v0.9.0`](https://github.com/jpeinadov/albion-zvz-rts/releases/tag/v0.9.0) — batallas de ejemplo contra jefes (5vBoss Constructor, 10vBoss Caballero de Morgana y 20vBoss Jefe de guerra) y auditoría reproducible de equilibrio de jefes (`npm run sim:boss` / modo Jefes en Pruebas automáticas) con informe de victorias, timeouts y banda objetivo.

> Demo estática sin PvP online. Para jugar online, descarga un paquete portable o ejecuta el servidor local.

---

## Qué puedes hacer

- **Batallas ZvZ 5v5, 10v10 y 20v20** con 137 armas T7, 18 secundarias, cascos, petos, botas, capas, pociones, comidas y 1831 hechizos reales (1656 fieles y 51 adaptados documentados; 473/30 entre los 503 seleccionables).
- **Encuentros PvE** contra 8 jefes T8 en 1vBoss, 5vBoss, 10vBoss y 20vBoss, con habilidades reales y fases al 70 % y 35 % de vida. Incluye **3 batallas de ejemplo contra jefes** (Constructor 5vBoss, Caballero de Morgana 10vBoss y Jefe de guerra 20vBoss) con escala de ejemplo declarada.
- **Auditoría de equilibrio de jefes**: `npm run sim:boss` (o el modo **Jefes** de Pruebas automáticas) y `npm run sim:boss:check` simulan cada jefe y tamaño con semillas deterministas y el autopiloto táctico, separan victorias del jugador, victorias del jefe y timeouts, y marcan los encuentros fuera de la banda objetivo (30–70 % de victorias del jugador y ≤30 % de timeouts).
- **Autopiloto táctico por unidad**: activado por defecto, con perfiles por rol (tanque, sanador, DPS distancia, DPS melee, soporte), perfiles personalizados con reglas avanzadas, intervención manual en cualquier momento y cambio de perfil en caliente. [Cómo configurarlo →](docs/AUTOPILOT.md)
- **Escuadrones y kiteo coordinado**: divide el equipo en hasta 4 escuadrones con centro/líder propios, anclas «mantenerse cerca de X» (centro del escuadrón, unidad concreta o punto fijo) y ciclo automático **Cargar → Retirar/Reagrupar → Cargar** según los cooldowns de las habilidades clave. Incluye la batalla de ejemplo guiada **20v20 · Kiteo en escuadrones**. [Ver ejemplo →](docs/examples/squads-example.json)
- **Control RTS**: selección múltiple, grupos de control, pathfinding A*, formación, cola de órdenes con `Mayús`, posturas, prioridades de objetivo, cámara 2.5D libre, minimapa y feedback visual.
- **Dos ritmos**: tiempo real (pausa y 2×) y por turnos WEGO (planificar y resolver 2,0 s).
- **PvP online** por salas privadas con código, en tiempo real (lockstep) o por turnos.
- **Análisis**: resumen en vivo con DPS/HPS/DTPS, overheal y escudos; línea de tiempo con curvas y marcadores; mapa de calor de daño, bajas y recorridos; exportación CSV/JSON/PNG.
- **Comparador A/B estadístico** con medias ± desviación, significancia aproximada e informes, usando el autopiloto configurado en ambos bandos.
- **Contenido**: 5 mapas, modos de objetivo **Captura de puntos** y **Reliquia**, combos, eventos activos, cambiaformas, Resurrección, Furia del Cielo, Enlace de almas y más.
- **Biblioteca local**: guarda equipos, builds y perfiles de comportamiento; importa las 266 builds comunitarias de [Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/) adaptadas a T7.0.
- **Replays deterministas** con importación/exportación, pausa, velocidad, deslizador y salto a eventos.

---

## Descargar y jugar

Cada release incluye paquetes portables **sin necesidad de instalar Node.js** (runtime incluido):

| Sistema | Archivo | Lanzador |
| --- | --- | --- |
| Windows x64 | `albion-zvz-rts-<versión>-windows-x64.zip` | `Iniciar.cmd` |
| Linux x64 | `albion-zvz-rts-<versión>-linux-x64.tar.gz` | `iniciar.sh` |
| macOS Apple Silicon | `albion-zvz-rts-<versión>-macos-arm64.zip` | `Iniciar.command` |
| macOS Intel | `albion-zvz-rts-<versión>-macos-x64.zip` | `Iniciar.command` |

1. Descarga el paquete de tu sistema desde [Releases](https://github.com/jpeinadov/albion-zvz-rts/releases).
2. Descomprímelo y ejecuta el lanzador. Se abrirá `http://127.0.0.1:8877`.
3. Para el **PvP online** necesitas el servidor local que incluye el paquete (o `npm start` desde el código) y dos navegadores/pestañas. El puerto se cambia con `PORT`.

La **demo de GitHub Pages** es 100 % estática: todos los modos locales, jefes, autopiloto, editor, comparador, replays y pruebas de balance funcionan; el PvP online muestra un aviso.

---

## Inicio rápido desde el código

Requisitos: Node 20+ y npm.

```bash
npm install
npm run dev:full      # interfaz en http://127.0.0.1:5173 + relay WS en :8877
```

Producción local:

```bash
npm run build
npm start             # http://127.0.0.1:8877 (interfaz + WebSocket)
```

---

## Autopiloto en 30 segundos

- Al iniciar una batalla, **todas las unidades juegan en Auto** con el perfil de su rol; la Batalla de ejemplo empieza en Manual para que la guía tenga sentido.
- En la **sala**, cada tarjeta tiene botón **Auto / Manual**, selector de perfil y selectores de **Escuadrón** y **Ancla**. Los botones **Perfiles** y **Escuadrones** abren el editor de perfiles/reglas y el del ciclo de kiteo por cooldowns.
- En **batalla**, la ficha de unidad permite cambiar **Control**, **Perfil**, **Escuadrón** y **Ancla** de lo seleccionado; la tecla **`G`** alterna Manual/Auto. La vida y el estado de los escuadrones se ven en la barra superior: azules a la izquierda y rojos a la derecha, con `Cargando/Reagrupando`, % de habilidades listas y % agrupados.
- Si das una orden manual a una unidad en Auto, pasa a **Manual** automáticamente («Control manual») para que el autopiloto no la sobrescriba. Vuelve a Auto cuando quieras.
- Ejemplos listos para copiar (perfiles, reglas por cooldowns/áncla y la batalla 20v20 de escuadrones) en **[docs/AUTOPILOT.md](docs/AUTOPILOT.md)** y **[docs/examples/](docs/examples/)**.

---

## Documentación

| Documento | Para qué sirve |
| --- | --- |
| [`docs/MANUAL.md`](docs/MANUAL.md) | Manual completo de juego: interfaz, controles, modos, jefes, combos, pruebas y autopiloto |
| [`docs/AUTOPILOT.md`](docs/AUTOPILOT.md) | Guía de la IA automática de batalla y recetas de configuración con ejemplos |
| [`docs/examples/autopilot-profiles.json`](docs/examples/autopilot-profiles.json) | Ocho perfiles de ejemplo del autopiloto en JSON (perfiles, reglas de cooldown y ancla) |
| [`docs/examples/squads-example.json`](docs/examples/squads-example.json) | Configuración de escuadrones, anclas y ciclos de la batalla de ejemplo 20v20 |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | Desarrollo: scripts, arquitectura, datos, pruebas, validación y límites técnicos |
| [`docs/BALANCE.md`](docs/BALANCE.md) | Pruebas automáticas de batallas y balance (`npm run sim*`) |
| [`docs/FIDELITY.md`](docs/FIDELITY.md) | Fidelidad al cliente: fórmulas, cobertura de hechizos y aproximaciones |
| [`docs/PVP_PROTOCOL.md`](docs/PVP_PROTOCOL.md) | Protocolo WebSocket y lockstep/WEGO del online |
| [`docs/PUBLISHING.md`](docs/PUBLISHING.md) | Git, CI, releases multi-SO, GitHub Pages y empaquetado |
| [`docs/DATA_PIPELINE.md`](docs/DATA_PIPELINE.md) | Cómo se sincroniza y compila el dataset T7 desde `ao-bin-dumps` |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Sprints completados y próximos pasos |
| [`docs/README.md`](docs/README.md) | Índice de toda la documentación |
| [`CHANGELOG.md`](CHANGELOG.md) | Historial de versiones |

El manual también está dentro de la app: botón **Manual de instrucciones** en la portada.

---

## Desarrollo y validación

```bash
npm run validate      # dataset + TypeScript + 160 tests + build
npm run sim:check     # batería estricta de batallas y balance
npm run sim:boss      # auditoría reproducible de equilibrio contra jefes
npm start &           # servidor de producción en :8877
npm run e2e:local && npm run e2e:features && npm run e2e:turns && npm run e2e:online
```

La guía de desarrollo, los scripts completos, la arquitectura y las limitaciones conocidas están en [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md). La publicación y las releases, en [`docs/PUBLISHING.md`](docs/PUBLISHING.md).

---

## Atribución y licencia

- Proyecto **no afiliado a Sandbox Interactive**. Uso educativo y de teoría de composiciones.
- Datos del juego: [ao-data/ao-bin-dumps](https://github.com/ao-data/ao-bin-dumps). Albion Online es propiedad de Sandbox Interactive GmbH.
- Fórmulas contrastadas con [All Things Albion](https://allthingsalbion.com/mechanics/). Iconos de objeto/hechizo desde la API oficial de render de Albion y respaldos locales.
- Builds comunitarias: [Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/) (`xescugc/albion-builds`), adaptadas a T7.0; todo el mérito original es de sus autores.
- Los paquetes portables incluyen el runtime oficial de Node.js (MIT) y `ws` (MIT). No se redistribuyen los volcados crudos de `ao-bin-dumps`.
- Código fuente sin `LICENSE` permisiva explícita por ahora; si quieres abrirlo con MIT/Apache-2.0 basta con añadir el archivo y referenciarlo aquí.
