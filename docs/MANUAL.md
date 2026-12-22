# Manual de instrucciones — Albion ZvZ RTS

Guía completa para instalar, configurar y jugar. Incluye el modo tiempo real, el modo por turnos, el PvP online, los encuentros contra jefes PvE con fases, combos y cambiaformas, mapas y modos de objetivo (Captura de puntos y Reliquia), autopiloto táctico programable con perfiles y reglas avanzadas, biblioteca de equipos/builds, comparador A/B estadístico, línea de tiempo y mapa de calor, replays y la batalla de ejemplo guiada.

---

## 1. Instalación y arranque

Requisitos: Node 20 o superior, npm y un navegador de escritorio con ratón y teclado.

> Si usas un **paquete portable de una release** (Windows/Linux/macOS), no necesitas Node ni `npm`: descomprime y ejecuta `Iniciar.cmd`, `Iniciar.command` o `iniciar.sh`. Se abre `http://127.0.0.1:8877`.

Desde el código fuente:

```bash
npm install
npm run dev:full
```

`dev:full` levanta la interfaz Vite en `http://127.0.0.1:5173` y el relay de salas en `ws://127.0.0.1:8877/ws`.

Producción:

```bash
npm run build
npm start
```

Abre `http://127.0.0.1:8877` (interfaz y WebSocket en el mismo puerto).

| Comando | Uso |
| --- | --- |
| `npm run dev:full` | Desarrollo completo: interfaz + salas online |
| `npm run dev` / `npm run dev:server` | Solo interfaz / solo relay |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm test` | 160 tests unitarios, de simulación, mecánicas, auditoría de habilidades, telegráfico, objetivo/casteo/canalización, tiempos de habilidad, cámara 2.5D, resumen de batalla, códigos de build, builds comunitarias, navegación/cola/posturas/audio, línea de tiempo/heatmap, mapas y objetivos, fases de jefe, comparador estadístico, autopiloto/perfiles/reglas/online/ejemplos JSON, ejemplos y auditoría de jefes, QoL y batería de balance |
| `npm run validate` | Dataset + tipos + tests + build |
| `npm run e2e:local` / `e2e:online` / `e2e:turns` / `e2e:features` | Pruebas con Chrome real (requieren servidor de producción en :8877) |
| `npm run data:update` | Descarga y compila datos nuevos de ao-bin-dumps (incluidos `mobs.json` y `transformations.json`) |
| `npm run builds:import` / `builds:refresh` | Importa/actualiza las builds comunitarias de Albion Builds · Muspelmheim adaptadas a T7 |
| `npm run release:local` / `release:all` | Empaqueta release portable para el sistema anfitrión / todos los targets (ver `docs/PUBLISHING.md`) |

## 2. Pantalla de inicio

Tres acciones principales:

1. **Preparar batalla contra la IA**: sala de preparación para elegir formato PvP (5v5, 10v10, 20v20) o encuentro PvE contra jefe (1vBoss, 5vBoss, 10vBoss, 20vBoss), escenario, ritmo, composiciones y empezar contra la IA.
2. **Duelo PvP online**: crear o unirse a una sala privada de dos jugadores.
3. **Batallas de ejemplo**: tutorial 5v5 y ejemplo 20v20 **Kiteo en escuadrones**.

En la barra superior están **Replays** (partidas locales grabadas, importar/exportar JSON), **Manual de instrucciones** y **Datos y fidelidad** (fuente, cobertura de hechizos, fórmulas y límites).

## 3. Sala de preparación (vs IA)

- **Formato PvP**: 5v5, 10v10 o 20v20.
- **Encuentro PvE · jefes de Albion**: 1 vs Jefe, 5 vs Jefe, 10 vs Jefe o 20 vs Jefe; al activarlo aparece el selector de los 8 jefes con su ficha (retrato, HP, armadura/res. mágica, daño, poder de habilidad, velocidad y habilidades con enfriamiento). El formato PvP se desactiva y el lado Rojo es el jefe.
- **Escenario**: Paso de las Tierras Altas, Ruinas Sumergidas, Puerta de Bronce, **Garganta de Cristal** (dos cuellos de botella entre agujas de cristal y rocas de cobertura) o **Calzada de Ceniza** (ruinas volcánicas con pasillos laterales y calzada central).
- **Objetivo** (solo modos PvP): **Eliminación** (clásica), **Captura de puntos** (dos zonas de control por mapa; permanecer en una zona sin enemigos la captura en 2,5 s; si ambos equipos están presentes queda disputada y no puntúa; cada zona controlada suma 2 puntos/s hasta 150) o **Reliquia** (la reliquia aparece en el centro; una unidad que la toca la lleva; entregarla en el círculo de su base suma 1 y reaparece a los 6 s; si el portador muere cae al suelo 1 s y queda libre; gana quien entregue 3 reliquias). En ambos modos la eliminación total también gana y, al agotarse el tiempo, desempata la puntuación de objetivo.
- **Ritmo**: Tiempo real o Por turnos (también en los encuentros PvE).
- **Equipos**: pestañas Equipo Azul (tú) y Equipo Rojo (IA) en PvP; en PvE solo se muestra tu equipo Azul. En local puedes editar ambos lados PvP.
- **Comportamiento por ranura**: cada tarjeta tiene un botón **Auto / Manual** (por defecto **Auto** en todas las unidades) y un selector de perfil de comportamiento integrado o personalizado (por defecto el perfil de su rol). El botón **Desactivar autopiloto** (o Activar autopiloto) cambia todas las ranuras del equipo a la vez.
- **Perfiles**: abre el editor de perfiles de comportamiento (ver §20) para crear, duplicar, editar o eliminar perfiles personalizados con reglas avanzadas. Se guardan en el navegador y viajan con los equipos y replays.
- **Cargar plantilla ZvZ**: restablece el equipo con una composición equilibrada (tanques, sanadores, DPS a distancia, soporte y cuerpo a cuerpo; incluye builds de cambiaformas) y muestra un aviso de confirmación. Si el equipo ya era la plantilla predeterminada, el aviso lo indica; tras editar builds, vuelve a aplicar la plantilla. En 1vBoss carga un DPS de fuego.
- **Plantillas Muspelmheim**: botón visible en la cabecera de cada equipo editable. Abre las composiciones y builds de [Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/) (la página de xescugc) directamente en la sala: elige una de las 19 composiciones y pulsa **Cargar composición** (se usan hasta el número de ranuras del formato y se completa con la plantilla ZvZ si faltan) o elige una **ranura de destino** y pulsa «Cargar» en una build filtrada. Todas están adaptadas y validadas para T7.0.
- **Equipos guardados / Guardar equipo**: biblioteca local de composiciones (ver §15).
- **Editar build**: abre el editor de una ranura.
- **Comparar A/B**: disponible en modos PvP; enfrenta tus equipos Azul y Rojo con IA en 3, 5, 10 o 20 semillas deterministas, respetando el objetivo elegido (ver §15).

Al pulsar **Iniciar batalla contra la IA** (o **Iniciar encuentro contra el jefe**) se genera una semilla aleatoria y empieza el combate. En modo local siempre controlas el equipo Azul. Las unidades arrancan en Auto salvo en la batalla de ejemplo (que empieza en Manual para la guía); puedes dejar que jueguen solas, cambiar perfiles en caliente o intervenir manualmente en cualquier momento.

## 4. Editor de builds

| Ranura | Contenido |
| --- | --- |
| Arma | Autoataque, habilidades Q/W/E y pasiva. Puede ser a una o dos manos. |
| Mano secundaria | Opcional; se descarta si el arma es a dos manos. |
| Cabeza | Activa + pasiva. |
| Pecho | Activa + dos pasivas propias. Aporta armadura, resistencia mágica y resistencia a CC. |
| Botas | Activa + pasiva. |
| Capa | Pasiva automática. |
| Poción | Se usa con la tecla `1`. |
| Comida | Se consume automáticamente al empezar la batalla. |

Pasos:

1. Pulsa **Editar build** en la tarjeta de la unidad.
2. Elige objetos en la columna izquierda; el desplegable de armas está agrupado por rama.
3. Elige habilidades en las tarjetas centrales: Q, W, E, pasiva del arma, activas y pasivas de casco, pecho y botas.
4. Revisa la columna derecha: estadísticas T7, vista previa del motor y validación.
5. Pulsa **Aplicar build**. Si hay errores, el botón permanece desactivado.

Opciones adicionales del editor:

- **Comunidad**: abre las **266 builds de 19 composiciones de [Albion Builds · Muspelmheim](https://xescugc.github.io/albion-builds/)** adaptadas a T7.0 (también accesibles desde la sala con **Plantillas Muspelmheim**). Incluye buscador por arma/rol/compos/contenido y filtros por composición, contenido y rol. El desplegable «Adaptada a T7.0 (N ajustes)» detalla los objetos o habilidades sustituidos (por ejemplo, comida o poción no disponibles en T7, o armas de T8/T9 normalizadas a T7.0). La fuente está fijada por commit en `data/albion-builds.lock.json` y el conector se actualiza con `npm run builds:import` / `npm run builds:refresh`.
- **Código**: genera un código corto `AZR1.…` con toda la build (objetos y habilidades) para copiarlo y compartirlo; en la misma ventana puedes pegar un código y cargarlo. Al importar se valida contra el dataset T7 y se rechaza si algún objeto o habilidad no es válido.

La validación impide:

- Arma a dos manos con mano secundaria.
- Habilidad que no pertenece a la ranura del objeto.
- Habilidades marcadas como No soportadas.
- Ranuras obligatorias vacías.

Los puntos de color junto a las habilidades indican fidelidad: verde = Fiel, ámbar = Adaptado, naranja = Limitado, rojo = No soportado. El detalle está en `docs/FIDELITY.md`.

## 5. Interfaz de batalla

### Barra superior

- **Izquierda**: Salir, formato, escenario y rival.
- **Centro**: salud total, unidades vivas de Azul y Rojo, y tiempo de combate (máximo 5:00 de simulación).
- **Derecha**:
  - **Cámara**: botones **Cenital** (vista 2D clásica) e **Isométrico** (vista inclinada 2.5D). En isométrico aparecen los botones para girar 45° a izquierda/derecha, el ángulo actual y restablecer (45°, zoom 1×). Los botones de zoom (alejar/acercar) están siempre disponibles.
  - Tiempo real local: Pausa/Reanudar y 1×/2×.
  - Por turnos: indicador «Turno N · fase» y botón **Finalizar turno**.
  - Online: etiqueta del modo y estado de la ronda.

### Campo de batalla

- Unidades azules: tu equipo. Rojas: rival.
- Barra sobre la unidad: salud. Barra fina azul debajo (unidad seleccionada o con el ratón encima): energía.
- Barra dorada sobre la unidad: lanzamiento o canalización en curso.
- Punto amarillo: aturdimiento u otro CC. Punto azul claro: escudo.
- Línea discontinua blanca: destino de las unidades seleccionadas.
- Líneas y aros dorados o rojizos: órdenes preparadas en modo por turnos.
- Círculo claro alrededor de las unidades seleccionadas.
- **Vista isométrica**: el terreno se inclina y se comprime en profundidad; las unidades y obstáculos muestran volumen vertical y se ordenan por profundidad, mientras que las sombras, áreas de suelo, zonas de aviso, líneas de rango, enlaces y clics se proyectan sobre el plano del suelo. Las fichas de unidad siguen siendo seleccionables con clic o caja de selección en pantalla. La cámara se gira con los botones 45° o con `Alt`+arrastrar, se **desplaza libremente por el mapa** arrastrando con el botón derecho o central, con las **flechas del teclado** o con el **minimapa**, y se acerca/aleja con la rueda del ratón (hacia el punto bajo el cursor) o los botones de zoom (45 %–350 %). Un **doble clic sobre una unidad** centra la cámara en ella; el botón de enfocar restablece centro, giro y zoom. El **minimapa** (esquina inferior derecha) muestra el mapa completo, obstáculos, unidades vivas, foco y polígono visible, y permite hacer clic o arrastrar para mover la cámara.
- **Movimiento táctico, formación y cola**: las unidades calculan rutas A* alrededor de pilares, rocas y ruinas (la línea de orden sigue los waypoints). Mover o atacar-mover en grupo despliega una formación en bloque con destinos separados. En tiempo real, **Mayús + clic derecho o Mayús + habilidad** encola la orden tras la actual (hasta 8 por unidad; la siguiente orden encolada se dibuja en ámbar discontinuo y la ficha muestra «Cola: N»); `S`, «Mantener» o una orden normal cancelan la cola.
- **Posturas, prioridad y foco**: en la ficha de la unidad (y en la tarjeta al pasar el ratón) puedes elegir **Postura** (Agresiva persigue y ataca enemigos cercanos; Defensiva solo responde si se acercan; Mantener no persigue) y **Prioridad** (Más cercano, Menos salud, Sanador, Jefe / héroe: jefe si está en alcance, si no el enemigo con más daño acumulado). El objetivo fijado por las unidades seleccionadas se marca con una retícula roja animada y un contador de foco si varias unidades lo comparten.
- **Autopiloto y comportamiento**: cada unidad en **Auto** juega sola según su perfil (por defecto el de su rol) y emite órdenes normales deterministas. En la ficha de unidad, los selectores **Control** (Auto/Manual) y **Perfil** se aplican a todas las unidades seleccionadas; el atajo `G` alterna Manual/Auto. Una orden manual dada a una unidad en Auto la pasa a Manual con aviso («Control manual») para que el autopiloto no la sobrescriba, y puedes devolverla a Auto cuando quieras. El roster y la tarjeta al pasar el ratón muestran AUTO/MAN y el perfil activo. Los cambios de comportamiento aparecen como marcador ⚙ en la línea de tiempo y se graban en replays/online.
- **Sonido procedural**: botón de altavoz y control de volumen en la barra superior (preferencias guardadas); los golpes, hechizos por escuela, curas, escudos, avisos de telegráfico enemigo, muertes y resultado se sintetizan con WebAudio sin ficheros externos. El clic de interfaz/órdenes también suena suavemente.
- **Resumen de batalla lateral (ocultable y con pestañas)**: el panel derecho tiene tres pestañas persistidas: **Resumen**, **Unidades** y **Registro**. En Resumen se muestran totales por equipo y por jugador con **daño**, **DPS** (daño / tiempo de combate), **curación eficaz**, **HPS**, **overheal** (curación desperdiciada), **daño recibido**, **DTPS**, **escudos absorbidos**, bajas y CC aplicado, además de barras comparativas por métrica. Puedes filtrar por **Ambos / Mi equipo / Rival** y ordenar por daño, DPS, curación, recibido o nombre (preferencias guardadas en `localStorage`). Al hacer clic en un jugador se despliega su desglose por habilidad (icono, daño, curación eficaz, escudos absorbidos, overheal, lanzamientos e impactos). El botón **Resumen** de la barra superior oculta o muestra todo el panel lateral para ganar espacio de campo.
- **Línea de tiempo, marcadores y mapa de calor**: encima del resumen aparece el panel **Línea de tiempo** con curvas de salud del equipo, daño acumulado, curación acumulada y (en modos de objetivo) puntos/reliquias, actualizadas cada 0,5 s de simulación. Debajo, una pista de marcadores muestra bajas (☠), lanzamientos de habilidad (✦, muestreados si hay muchos), fases de jefe (♛) y eventos de objetivo (⚑); al pasar el ratón se lee el evento y al hacer clic en un replay se salta a ese instante. Los botones **Mapa de calor** (Ninguno / Daño / Bajas / Recorridos) superponen la capa analítica en el campo y en el minimapa: celdas de daño recibido (1 m, escala raíz), marcas de bajas por equipo o trayectorias por unidad (las seleccionadas resaltadas). **Exportar PNG** descarga una captura cenital del mapa con la capa activa. En replays hay además un deslizador para reconstruir la partida en cualquier segundo.

### Paneles

- **Tu equipo / Equipo rival** (pestaña Unidades): salud, daño acumulado y estado. Clic en una tarjeta para seleccionar esa unidad.
- **Órdenes preparadas** (solo por turnos, pestaña Unidades): lista de órdenes en cola.
- **Registro de combate** (pestaña Registro): bajas y eventos; pulsa «Mostrar».
- **Ficha de unidad** (abajo izquierda): build, salud, energía, armadura, resistencia mágica, resistencia a CC, velocidad, estados activos, **Control** (Auto/Manual), **Perfil** de comportamiento, postura y prioridad.
- **Barra de habilidades** (abajo centro): Q W E del arma, R pecho, D casco, F botas, 1 poción. El número grande es el enfriamiento restante; arriba a la derecha se muestra el coste de energía en ⚡. Un botón deshabilitado o atenuado no está disponible.
- **Resumen** (abajo derecha): seleccionadas/vivas, daño infligido, curación y órdenes preparadas.

## 6. Controles

Al pulsar una habilidad que requiere objetivo, la barra de estado indica el tipo: si es de **suelo** debes hacer clic en el terreno (se dibuja el área o el cono/línea); si es de **objetivo** debes hacer clic sobre una unidad válida (la unidad se resalta y, si está fuera de rango, el aro se muestra gris). Un clic en el suelo con una habilidad de objetivo no lanza nada.

| Entrada | Acción |
| --- | --- |
| Clic izquierdo en unidad propia | Seleccionar. Mayús + clic añade o quita. |
| Arrastrar con clic izquierdo | Caja de selección de unidades propias. |
| Clic izquierdo en vacío | Deseleccionar (salvo que estés apuntando una habilidad). |
| Clic derecho en suelo | Mover. |
| Clic derecho sobre enemigo | Atacar a ese enemigo. |
| Clic derecho o `Esc` mientras apuntas | Cancelar el apuntado. |
| `A` y clic izquierdo | Ataque-movimiento: avanzar atacando lo que se encuentre. |
| `S` | Parar. En planificación por turnos, retira las órdenes de las unidades seleccionadas. |
| `H` | Mantener posición. |
| `Q` `W` `E` | Habilidades del arma. Si necesitan objetivo, pulsa la tecla y luego clic izquierdo sobre el objetivo o el suelo. |
| `R` | Habilidad activa del pecho. |
| `D` | Habilidad activa del casco. |
| `F` | Habilidad activa de las botas. |
| `1` | Poción. |
| `Ctrl`/`⌘` + `1`…`6` | Guardar la selección actual en el grupo de control 1–6 (se muestra como chip en el resumen de selección). |
| `Mayús`/`Alt` + `1`…`6` | Seleccionar las unidades vivas del grupo 1–6 (también haciendo clic en su chip). |
| `Espacio` | Pausa / reanudar en tiempo real local (también durante la reproducción de un replay). |
| `Enter` | Por turnos: finalizar la planificación y resolver el turno (o esperar al rival en online). |
| `Esc` | Cancelar apuntado. |
| Rueda del ratón sobre el campo | Zoom libre de la cámara (45 %–350 %), manteniendo el punto bajo el cursor. |
| Arrastrar con botón derecho o botón central | Mover la cámara por cualquier parte del mapa (un clic derecho sin arrastre sigue siendo orden). |
| `Alt` + arrastrar | Girar la cámara en vista isométrica (arrastre horizontal continuo). |
| `←` `↑` `→` `↓` | Desplazar la cámara por el mapa (10 % del viewport por pulsación). |
| Doble clic en una unidad | Centrar la cámara en esa unidad. |
| Minimapa (inferior derecha) | Clic o arrastre para mover la cámara; muestra unidades vivas, obstáculos y encuadre visible. |
| Botón **Resumen** (barra superior) | Ocultar o mostrar el panel lateral de resumen de batalla. |
| Pestañas del panel lateral | **Resumen** (métricas), **Unidades** (roster/órdenes) y **Registro** (combate); la pestaña activa se recuerda. |
| Sala: **Cargar plantilla ZvZ** / **Plantillas Muspelmheim** | Restablecer la plantilla integrada con aviso / abrir las 19 composiciones y 266 builds de xescugc para cargar una composición completa o una build en la ranura elegida |
| `Mayús` + clic derecho / Mayús + habilidad (tiempo real) | Encolar mover/atacar/atacar-mover/lanzar tras la orden actual. `S` o una orden normal cancelan la cola. |
| Ficha de unidad: Postura / Prioridad | Cambiar la postura (Agresiva, Defensiva, Mantener) y la prioridad (Más cercano, Menos salud, Sanador, Jefe/héroe) de las unidades seleccionadas. |
| Botón de sonido / volumen (barra superior) | Silenciar o activar el audio procedural y ajustar el volumen (se guarda en `localStorage`). |
| `G` | Alternar las unidades seleccionadas entre control Auto (autopiloto) y Manual. |
| Ficha de unidad: Control / Perfil | Cambiar las unidades seleccionadas entre Auto y Manual y elegir su perfil de comportamiento (integrado o personalizado) en mitad de la batalla. |
| Sala: Perfiles / Desactivar autopiloto | Editar perfiles (reglas avanzadas incluidas) o activar/desactivar el autopiloto de todas las ranuras del equipo. |
| Panel Resumen: Línea de tiempo | Curvas en vivo (salud, daño, curación, objetivo) y marcadores de eventos; en un replay, clic en un marcador para saltar a ese instante. |
| Panel Resumen: Mapa de calor | Capas Ninguno / Daño / Bajas / Recorridos en campo y minimapa; botón **Exportar PNG** para descargar la captura cenital. |
| Replay: deslizador **Repetición** | Arrastrar para reconstruir la partida en ese segundo exacto y continuar la reproducción desde ahí. |
| HUD de objetivo | Puntos/reliquias, meta y estado de zonas o reliquia en la esquina superior izquierda del campo. |

Las órdenes se aplican a todas las unidades seleccionadas. Las que no tengan la habilidad, estén en enfriamiento, sin energía o no puedan actuar simplemente la ignoran.

Al confirmar una orden aparece un **aviso breve** sobre el campo (p. ej. «➜ Mover · 3 unidades», «⚔ Atacar objetivo · 1 unidad», «✨ Habilidad Q · 2 unidades») y un **aro de confirmación** en el destino u objetivo; las líneas discontinuas de las unidades seleccionadas indican su destino actual. En por turnos, las órdenes preparadas se dibujan en dorado/rojizo y se listan en el panel derecho.

## 7. Modo tiempo real

- La simulación avanza de forma continua en pasos fijos de 50 ms.
- En local puedes pausar con `Espacio` y acelerar a 2×.
- La IA normal decide aproximadamente cada 0,24 s.
- Enfriamientos, energía, DoT/HoT, canalizaciones y movimiento avanzan en tiempo real.
- En online se usa lockstep de 100 ms: cada jugador envía sus órdenes y ambos clientes aplican primero las de Azul y después las de Rojo cuando han llegado ambas tramas.

## 8. Modo por turnos (WEGO)

Los dos bandos preparan sus órdenes en paralelo y las ejecutan a la vez. Durante la planificación no corre el reloj.

### Ciclo de un turno

1. **Planificación** (mundo congelado):
   - Selecciona unidades y emite órdenes igual que en tiempo real: clic derecho para mover o atacar, tecla de habilidad y clic para lanzarla.
   - Las órdenes se acumulan en la lista «Órdenes preparadas» y se dibujan como líneas y aros en el mapa.
   - Cada unidad tiene un **rango de movimiento por turno = velocidad efectiva × 2,0 s**, dibujado como un aro azul alrededor de las unidades seleccionadas. El clic derecho de movimiento o ataque-movimiento se recorta a ese rango: si haces clic más lejos, el destino se ajusta al límite (y se evita caer dentro de un obstáculo).
   - **Una sola acción por unidad y turno**: cada unidad solo puede tener una orden por turno, ya sea mover, atacar, atacar-mover o lanzar una habilidad. Cualquier orden nueva para esa unidad sustituye por completo a la anterior (también si era una habilidad ya preparada y también si la nueva es una habilidad distinta). No se pueden encadenar dos habilidades ni combinar movimiento y lanzamiento en el mismo turno.
   - `S` retira la orden (incluida cualquier habilidad) de las unidades seleccionadas.
   - La energía y los enfriamientos no cambian hasta la resolución.
2. **Finalizar turno**: pulsa **Finalizar turno** o `Enter`. La IA planifica como máximo una acción por unidad sobre el estado congelado y, después, se aplican las órdenes del jugador y las de la IA.
3. **Resolución (2,0 s)**: se simulan 40 ticks de 0,05 s con todos los equipos activos: movimiento, autoataques, lanzamientos, canalizaciones, CC, DoT/HoT, escudos, etc. Durante la ventana del turno cada unidad puede ejecutar **como máximo un lanzamiento de habilidad** (el Mundo bloquea cualquier segundo intento aunque lleguen órdenes duplicadas) y nunca puede lanzar dos habilidades en el mismo tick. Las órdenes cuya habilidad esté en enfriamiento o sin energía suficiente no se ejecutan.
4. **Siguiente turno**: se abre otra planificación con el estado resultante y sube el contador de turno. La partida termina por eliminación o al agotarse los 5:00 de simulación.

### Particularidades

- En planificación los enfriamientos y la energía están congelados; solo avanzan durante la resolución. Una habilidad usada en el turno N estará lista cuando hayan pasado suficientes segundos simulados, no de tiempo real de planificación.
- Los efectos de CC, DoT y HoT descuentan su duración durante la resolución.
- Las habilidades con tiempo de lanzamiento se inician al aplicar las órdenes de la unidad; la propia orden de la unidad ya no puede ser otra cosa ese turno (una acción por unidad y turno). Si la unidad es aturdida o interrumpida durante la resolución, el lanzamiento se cancela.
- Las canalizaciones de varios pulsos (por ejemplo Lluvia de flechas, 4 pulsos cada 0,5 s) pueden continuar en el turno siguiente si no terminan dentro de los 2,0 s.
- La IA por turnos (y la IA de los jefes) planifica una sola acción por unidad y turno (poción si está muy herida, curación/defensa/ultimate si es útil, o ataque/movimiento) y sus órdenes se aplican a la vez que las tuyas. En tiempo real la IA y los jefes también respetan que una unidad no lance dos habilidades en el mismo tick.
- No hay pausa ni velocidad 2× en modo por turnos; el tiempo solo corre durante la resolución, animada a velocidad 1× en local. En online por turnos la resolución es inmediata al recibir ambas tramas.
- El botón muestra «Finalizar turno (n)» con el número de órdenes preparadas; durante la resolución aparece «Resolviendo…». En online verás «Esperando al rival…» si ya enviaste tus órdenes y «Resolviendo…» cuando lleguen las suyas.

### Consejos tácticos

- Coloca tanques delante y rangos y sanadores detrás: en la resolución las unidades atacan al objetivo enemigo más cercano o al que les ordenaste.
- Los aros azules muestran el alcance de movimiento del turno. Cada unidad usa su propia velocidad: un sanador ralentizado tendrá un aro más pequeño que un tanque sin ralentizar.
- Usa ataque-movimiento (`A` + clic) para avanzar atacando lo que se encuentre.
- Los sanadores curan al aliado más débil dentro de su rango; es útil ordenar curación antes de que termine la pelea.
- Concéntrate en un objetivo: la resiliencia por foco reduce el daño cuando muchos atacantes distintos golpean al mismo objetivo, pero un foco coordinado con CC suele eliminar a un sanador enemigo antes de que cure.

## 9. Batallas de ejemplo

### Tutorial básico 5v5

1. Pulsa **Batalla de ejemplo** en la portada.
2. Elige **Tiempo real** o **Por turnos** en la sección del tutorial básico.
3. Se carga automáticamente: 5v5, Paso de las Tierras Altas, semilla fija 2026, equipo Azul = plantilla ZvZ, equipo Rojo = plantilla ZvZ controlada por una IA fácil.

### Ejemplo 20v20 «Kiteo en escuadrones»

En el mismo diálogo, la sección **20 vs 20 · Kiteo en escuadrones** carga un ejemplo con dos escuadrones independientes por bando (Alfa en ranuras 1–10, Bravo en 11–20) y el autopiloto activo. Sirve para aprender las funciones nuevas:

- **Ancla**: el tanque de cada escuadrón es el ancla de sus compañeros (≤7 m); el tanque se ancla al centro del escuadrón (≤6 m).
- **Ciclo de kiteo por cooldowns**: cuando las habilidades clave Q/W/E listas del escuadrón bajan del umbral, todo el escuadrón se retira a reagruparse; cuando vuelven a estar listas y el bloque está agrupado, todos cargan a la vez.
- **Barra superior de escuadrones**: a la izquierda se ve la vida y el estado de los escuadrones azules y a la derecha los rojos, todos a la vez: barra de vida, vivos, `%` de vida, estado *Cargando/Reagrupando*, `%` de habilidades listas y `%` agrupados. En el campo se dibuja el círculo de reagrupamiento del líder.
- **Retirada corta**: en *Reagrupando* las unidades se mueven a un punto fijo calculado al iniciar el repliegue (entre 1,5 y 3,5 m detrás del centro, lejos del enemigo), se quedan en `hold` y no siguen retrocediendo mientras esperan cooldowns; así la vuelta a cargar cuesta poco.
- **Guía interactiva de 5 pasos**: seleccionar una unidad, mirar la barra de escuadrones, observar una retirada corta coordinada, ver la vuelta a cargar y probar a cambiar **Escuadrón**, **Ancla** o **Control** en caliente (o `G`).

### Ejemplos contra jefes

En el mismo diálogo, la sección **Ejemplos contra jefes** (visible también en la demo estática) ofrece tres encuentros jugables con la escala de ejemplo indicada en cada tarjeta:

- **Iniciación · 5vBoss Constructor avaloniano**: equipo recomendado de 5 y autopiloto táctico; escala de ejemplo ×0,6 de vida y ×0,8 de daño respecto a la escala estándar de 5vBoss.
- **Intermedio · 10vBoss Caballero de Morgana**: 10 unidades contra cadena infernal, artillería en tres oleadas y furia final; escala ×0,35 de vida y ×0,25 de daño.
- **Avanzado · 20vBoss Jefe de guerra**: 20 unidades frente a torbellino, embestidas y furia del berserker; escala ×0,6 de vida y ×0,7 de daño.

Cada ejemplo usa las habilidades y fases reales del jefe, semilla fija y el equipo recomendado para su tamaño; el título y la tarjeta muestran siempre que la escala es de ejemplo. Para jugar con la escala estándar de 1/5/10/20 vs Jefe, usa la sala de preparación o el proceso de auditoría de `npm run sim:boss` (ver §18 y `docs/BALANCE.md`).

### IA fácil

- Empieza a reaccionar a partir de los 2,5 s y decide cada 0,7 s.
- No usa habilidades, pociones ni activas de armadura o botas: solo se mueve y autoataquea.
- Sirve para aprender a mover, atacar y encadenar habilidades sin presión.

### Guía interactiva

El panel «Guía de ejemplo» aparece en la esquina superior izquierda del campo y va marcando los pasos:

1. **Selecciona una unidad tuya**: clic izquierdo en una unidad azul o en su tarjeta del panel derecho.
2. **Muévete por el campo**: clic derecho en el suelo.
3. **Ataca a un enemigo**: clic derecho sobre un enemigo, o `A` y clic en el suelo.
4. **Lanza una habilidad Q**: pulsa `Q` y luego clic izquierdo sobre el objetivo o el suelo. Ejemplo: con el tanque, Giro potente golpea en cono.
5. **Lanza una habilidad E**: pulsa `E` y elige objetivo. Con el tanque, Placaje se lanza sobre el suelo: haz clic cerca de un grupo de enemigos.
6. **Bebe una poción**: selecciona una unidad y pulsa `1`.
7. **Gana la batalla**: elimina a las cinco unidades rojas.

Cada paso se marca solo al completarlo. Puedes ocultar la guía con «Ocultar» y recuperarla con «Mostrar guía»; el botón «Abrir manual completo» abre este manual sin salir de la partida. El botón **Repetir ejemplo** vuelve a empezar la misma batalla de ejemplo.

> En modo por turnos los pasos se marcan al preparar las órdenes, no cuando se ejecutan, porque la guía observa los comandos encolados. Para ganar, pulsa Finalizar turno después de preparar tus ataques y habilidades.

## 10. PvP online

### Crear una sala

1. Pulsa **Duelo PvP online**.
2. Rellena tu nombre, formato, mapa y **ritmo** (tiempo real o por turnos).
3. Pulsa **Crear sala y entrar**. Recibirás un código de 4 caracteres y serás el equipo Azul (anfitrión).

### Unirse

1. El invitado pulsa **Duelo PvP online**, escribe el código y pulsa **Unirse y entrar**. Entra como equipo Rojo.
2. El anfitrión puede cambiar modo, mapa y ritmo antes de que ambos estén listos. Al hacerlo se descartan los equipos guardados y hay que guardarlos de nuevo.

### Preparar y empezar

1. Cada jugador edita su equipo en la sala (plantilla ZvZ o builds propias).
2. Pulsa **Guardar equipo**. El estado cambia a «Equipo guardado en la sala».
3. Con el equipo guardado y el rival también listo, pulsa **Listo**. Si el anfitrión cambia algo, hay que volver a guardar.
4. Cuando ambos están listos, el servidor reparte una semilla y la batalla empieza en los dos navegadores.

### Online en tiempo real

- Los clientes avanzan en turnos lockstep de 100 ms (2 ticks de 50 ms).
- En cada turno se envían las órdenes acumuladas; cuando ambos clientes tienen las dos tramas, aplican Azul y después Rojo y simulan dos ticks.
- Si la red o un cliente se atrasa, el juego se ralentiza pero no se desincroniza.

### Online por turnos

1. El anfitrión elige **Por turnos** al crear o configurar la sala.
2. Durante la planificación cada jugador prepara sus órdenes y pulsa **Finalizar turno** (o `Enter`).
3. Al pulsarlo se envía la trama de la ronda al rival. Si el rival ya envió las suyas verás «Rival listo · te toca planificar»; si envías tú primero verás «Esperando al rival…». El indicador de turno muestra una cuenta atrás de 60 s: al agotarse, tus órdenes preparadas se envían automáticamente para que nadie pueda bloquear la partida.
4. En cuanto ambos han enviado, los dos clientes aplican las órdenes (primero Azul y luego Rojo) y simulan 40 ticks (2,0 s) de combate. La ronda avanza y se abre la siguiente planificación.
5. El servidor no simula el combate: solo valida equipos, gestiona la sala y reenvía las tramas.

### Reglas comunes

- No puedes controlar unidades del rival: el motor filtra siempre por jugador.
- Gana quien elimine a todas las unidades rivales; si se agota el tiempo (5 min simulados), gana quien tenga más unidades vivas y, en empate, más salud total. En por turnos online la resolución es inmediata, pero idéntica en ambos clientes.
- Si un jugador sale de la sala o cierra la pestaña, el otro recibe el aviso «El rival abandonó la partida» y se vuelve al menú.
- No hay reconexión ni guardado de partida online: si se pierde la conexión hay que crear otra sala.
- En el editor de la sala solo se edita tu propio equipo; el panel del rival está en modo lectura.

## 11. Datos, fidelidad y actualización

- Fuente: `ao-data/ao-bin-dumps`, commit fijado en `data/lock.json` (actualmente `d277a5cf8a` del 26-11-2026).
- El dataset T7 se compila con `npm run data:update`; después ejecuta `npm run validate`.
- El botón «Datos y fidelidad» de la portada muestra la cobertura de hechizos y las reglas extraídas de `gamedata.json`.
- Detalle técnico: `docs/FIDELITY.md`; proceso de datos: `docs/DATA_PIPELINE.md`; protocolo de red: `docs/PVP_PROTOCOL.md`.

Recuerda que es un simulador para teoría de composiciones: no reproduce todos los sistemas del cliente (monturas, recolección, invocaciones de esbirros). Los combos, eventos activos, habilidades especiales, cambiaformas, fases de jefe, mapas y modos de objetivo sí están implementados; consulta `docs/FIDELITY.md` para el detalle y las aproximaciones.

## 12. Preguntas frecuentes y problemas

**No se conecta el PvP online.**
Comprueba que el relay está arrancado: en desarrollo `npm run dev:full` (Vite :5173 + WS :8877); en producción `npm run build` y `npm start` (:8877). En desarrollo el cliente busca el WebSocket en el puerto 8877 del mismo host. En la **demo estática de GitHub Pages** el PvP online no está disponible a propósito (no hay relay WebSocket): usa un paquete portable de las releases o ejecuta el servidor en local.

**El botón Listo está desactivado.**
Falta guardar tu equipo en la sala o que el rival lo haya guardado. Si el anfitrión cambia modo, mapa o ritmo, los equipos guardados se descartan y hay que guardarlos otra vez.

**Una habilidad no se lanza.**
Revisa el enfriamiento (número sobre el icono), la energía (⚡), que la unidad no esté aturdida o silenciada, que hayas hecho clic en un objetivo válido tras pulsar la tecla y, en por turnos, que la orden aparezca en «Órdenes preparadas».

**En por turnos preparé una habilidad y no se ejecutó.**
Puede que la unidad no tuviera energía suficiente al resolverse (otras órdenes del mismo turno se aplican antes), estuviera en enfriamiento o aturdida o silenciada, o que una orden de movimiento posterior haya cancelado el lanzamiento con tiempo de lanzamiento.

**No puedo guardar una build.**
El editor muestra el error en «Validación»: habilidad de otra ranura, arma a dos manos con mano secundaria, ranura obligatoria vacía o habilidad no soportada.

**La batalla online va lenta.**
El lockstep espera las tramas de los dos clientes. Pestañas en segundo plano, mucha latencia o un cliente ocupado ralentizan los turnos; mantén ambas pestañas activas.

**¿Puedo jugar sin conexión?**
La batalla local contra IA y el tutorial funcionan sin servidor si ya has cargado la app. Los iconos de objeto y hechizo se descargan de servicios externos; si no hay red se muestran sustitutos con iniciales.

**¿Cómo actualizo los datos tras un parche de Albion?**
`npm run data:update` y luego `npm run validate`; reinicia la app si estaba arrancada.

**El jefe no recibe el daño que esperaba.**
Los jefes conservan su armadura, resistencia mágica y resistencia a CC reales de su ficha T8 (87 380 o 99 999 de CC en varios): el control de masas apenas les afecta. En 1vBoss, 5vBoss y 10vBoss su HP y su daño están escalados respecto a 20vBoss; la ficha del selector muestra la HP efectiva y el multiplicador de daño.

**Una habilidad tiene la etiqueta COMBO y no sé qué hacer.**
Vuelve a pulsar la misma tecla antes de que caduque la ventana (el tooltip muestra los segundos restantes y el siguiente hechizo). Si la ventana expira se aplica el enfriamiento de castigo. Algunas habilidades se autoactivan al agotarse la ventana (Tiro de halcón, Puñetazo en picado) o permiten repetir el disparo mientras dure la ventana (Flecha Celeste de Furia del Cielo, cada 0,5 s).

**No puedo resucitar a un aliado.**
Resurrección solo funciona con aliados derribados hace menos de 10 s (aro dorado con cruz), dentro de 12 m y que no tengan la penalización de resurrección reciente (180 s). Selecciona el bastón sagrado, pulsa `W` y haz clic sobre el cadáver.

**¿Dónde están mis equipos, builds y replays?**
En el `localStorage` del navegador. Se borran si limpias los datos del sitio. Los replays también se pueden descargar como JSON y volver a importar desde «Replays» o desde «Importar replay JSON».

## 13. Atajos de teclado

- `Q` `W` `E`: habilidades del arma.
- `R`: activa del pecho. `D`: activa del casco. `F`: activa de las botas.
- `1`: poción.
- `Ctrl`/`⌘` + `1`…`6`: guardar grupo de control. `Mayús`/`Alt` + `1`…`6`: recuperarlo.
- `A` + clic: ataque-movimiento.
- `S`: parar (o retirar órdenes en planificación por turnos).
- `H`: mantener posición.
- `Espacio`: pausa en tiempo real local.
- `Enter`: finalizar turno en por turnos.
- `Esc`: cancelar apuntado.

## 14. Buenas prácticas para probar composiciones

1. Fija modo, mapa y ritmo; cambia solo una build por experimento. Usa «Guardar equipo» para conservar variantes y «Comparar A/B» para enfrentar dos composiciones con IA en varias semillas.
2. Carga la misma plantilla en Azul y Rojo para comparar dos variantes; en local ambos equipos son editables.
3. Usa la tabla final (daño, curación, daño recibido, bajas), el registro de combate y los replays para evaluar cada rol.
4. En online, acuerda antes el ritmo: el anfitrión lo decide y el invitado lo ve en la sala.
5. Recuerda la resiliencia por foco: repartir daño entre muchos no equivale a concentrarlo en un objetivo, y el escalado de AoE premia golpear a varios objetivos a la vez.
6. Contra jefes, comprueba en su ficha qué habilidades tienen y su enfriamiento; los jefes con `attacktype: none` solo hacen daño con hechizos y los de `movespeed: 0` no se mueven.

## 15. Biblioteca, comparador A/B y replays

### Guardar y cargar equipos
- En la sala de preparación (o en la sala online) pulsa **Guardar equipo** en el lado editable: escribe un nombre y se guarda la lista de builds validadas en el `localStorage` del navegador.
- **Equipos guardados** abre la biblioteca: muestra nombre, número de builds, modo original, fecha y miniaturas de las armas. **Cargar** aplica el equipo al lado activo; si el formato actual tiene menos ranuras se recorta y si tiene más se completa con builds de tu equipo actual (se avisa con un mensaje).
- Las builds se revalidan contra el dataset T7 al cargar: si una build guardada ya no es válida (por ejemplo tras actualizar datos), se descarta.

### Guardar y cargar builds
- En el editor de build pulsa **Guardar build** (desactivado si hay errores de validación) y ponle un nombre.
- **Cargar build** abre la biblioteca de builds con arma, armadura, casco, botas y fecha. Al cargar una build se rellena el borrador del editor; pulsa **Aplicar build** para confirmarla en la ranura.

### Comparador A/B estadístico
- En la sala de preparación con formato PvP pulsa **Comparar A/B**. Se muestran las plantillas actuales de Azul (A) y Rojo (B), se respeta el objetivo elegido (Eliminación, Puntos o Reliquia) y ambos bandos juegan con el **autopiloto táctico** según los perfiles y modos Auto/Manual configurados en la sala (las unidades en Manual permanecen inactivas si no reciben órdenes).
- Elige 3, 5, 10 o 20 semillas y pulsa **Simular A vs B**. La IA normal controla ambos equipos en partidas deterministas de hasta 120 s con semillas `base + i·7919`.
- Resultado: porcentaje de victorias, empates y tasa por bando, y una tabla de medias ± desviación estándar (muestral, n−1) de daño, DPS, curación, HPS, daño recibido, DTPS, supervivientes, supervivencia media (tiempo vivo), tiempo medio de muerte, lanzamientos de habilidad, overheal y escudos absorbidos. Incluye una prueba de significancia aproximada (z bilateral sobre la diferencia de victorias A−B por semilla, con IC 95 % y valor p; se marca como significativa si p < 0,05) y exportación del informe en CSV (una fila por semilla + resúmenes + significancia) o JSON (configuración, agregados, desviaciones, significancia y partidas). Los equipos no se modifican.

### Replays, exportación y análisis
- Las batallas locales contra IA (incluidos los encuentros contra jefes y el ejemplo de escuadrones, pero no el tutorial ni las reproducciones) se graban automáticamente al terminar: configuración inicial (modo, mapa, objetivo, semilla, equipos, jefes, **comportamientos Auto/Manual + perfiles**, **escuadrones y anclas por ranura**) + todas las órdenes aplicadas con su tick (jugador, IA y autopiloto, incluidos los comandos `behavior`) + resultado.
- En la portada, **Replays** lista las últimas partidas grabadas. Puedes **Ver replay**, **Descargar JSON**, **Eliminar** o **Importar replay JSON** (se valida el modo, mapa, semilla, equipos y comandos; los replays antiguos sin objetivo se cargan como Eliminación). La lista muestra el objetivo y la puntuación de objetivo del resultado.
- Durante la reproducción se crea un mundo nuevo con la misma semilla y se reaplican las órdenes en su tick exacto: el resultado es idéntico al original. Se muestra la etiqueta «Repetición · N órdenes», se puede pausar con `Espacio` y cambiar la velocidad con el botón 1×/2×; las órdenes manuales están desactivadas. La línea de tiempo sincronizada permite arrastrar el deslizador de repetición o pulsar un marcador para reconstruir el mundo aplicando las órdenes grabadas hasta ese tick y continuar la reproducción desde ahí; la pausa se mantiene al saltar.
- En la pantalla de resultados: **Descargar replay** (JSON con setup, órdenes y resultado), **Exportar CSV** (equipo, unidad, daño, curación, daño recibido, bajas, estado y objetivo, más fila de resultado), **Informe JSON** (configuración, resultado, resumen, línea de tiempo, eventos y heatmap) y **Exportar imagen** (captura PNG cenital). El resultado incluye la línea de tiempo postpartida y, en modos de objetivo, la puntuación de puntos o reliquias en el marcador y en el motivo. Un replay no ofrece «Revancha»; puedes volver al menú o abrirlo de nuevo desde «Replays».

## 16. Jefes PvE y combos

### Encuentros contra jefes
- Los 8 jefes T8 disponibles: Azaryon el Dragón de Fuego, Constructor avaloniano, Capitán caballero avaloniano, Jefe de guerra, Caballero de Morgana, Basilisco de cristal avaloniano, Sir Bedivere y Archimaga avaloniana.
- **1vBoss / 5vBoss / 10vBoss / 20vBoss**: tu equipo tiene 1, 5, 10 o 20 unidades; el jefe recibe escala progresiva de HP y daño (3,5 %/36 %, 15 %/60 %, 32 %/80 %, 100 %/100 %). La ficha del selector muestra la HP efectiva y el multiplicador de daño.
- El jefe usa sus habilidades reales con enfriamientos adaptados y una IA que elige objetivos por rango, agrupa objetivos para áreas y mantiene su autoataque si lo tiene. En modo por turnos planifica hasta 3 habilidades por turno.
- **Fases**: al 70 % de salud (fase 2) y al 35 % (fase 3) el jefe se refuerza (daño y poder de habilidad ×1,2/×1,25 acumulativos, +15 % de reducción de enfriamiento y velocidad, escudo del 6 %/10 % de vida máxima, enfriamientos pendientes a la mitad) y su IA acelera sus decisiones (0,4 → 0,32 → 0,24 s) para encadenar telegraphs. El log, el texto flotante, la línea de tiempo y el hover muestran la fase.
- En el campo, el jefe se dibuja con un marco circular mayor, aro dorado, retrato propio y su nombre. Al pasar el ratón se ve su tarjeta con salud, resistencias, velocidad y sus habilidades. Su fila en «Equipo rival» muestra la insignia JEFE.
- Algunas habilidades de área del jefe marcan antes su zona de efecto/daño (ver §17): aparece un círculo, cono o línea roja con el nombre de la habilidad y una cuenta atrás; tienes al menos 1,0 s (o el `hitdelay` del hechizo si es mayor) para sacar a tus unidades de la zona. El efecto solo se aplica al impactar y solo a quien siga dentro.
- Los jefes conservan su resistencia a CC real (muy alta en T8), por lo que aturdir/inmovilizar apenas funciona. Los jefes con `movespeed: 0` no se mueven y los de `attacktype: none` solo atacan con hechizos.

### Combos (multispell)
- Cuando una habilidad abre una ventana de combinación, el botón se ilumina, muestra la etiqueta dorada **COMBO** y cambia su icono/nombre al del siguiente hechizo; el tooltip indica los segundos restantes y el nombre del siguiente paso.
- Pulsa la misma tecla otra vez antes de que caduque para encadenar el siguiente hechizo (tiene su propio coste, lanzamiento y enfriamiento). Si la ventana caduca sin completarla, la habilidad entra en el enfriamiento de castigo (`timeoutcooldown`).
- Cadenas autoactivadas (Tiro de halcón, Puñetazo en picado): el siguiente paso se lanza solo al agotarse la ventana. Seguimientos repetibles (Flecha Celeste): vuelve a pulsar mientras dure la ventana; hay un intervalo mínimo de 0,5 s entre disparos.
- La barra de habilidades y la IA usan el hechizo activo del combo, así que también puedes ver a la IA encadenar habilidades.

### Habilidades especiales
- **Resurrección** (W del bastón sagrado): apunta a un aliado derribado hace menos de 10 s (aro dorado + cruz). Lo revive con el 30 % de su salud; no podrá volver a resucitarse durante 180 s. Si tienes seleccionadas varias unidades, solo la que tenga la habilidad la lanzará.
- **Triple patada** (W de guantes): apunta al suelo. El luchador carga (mínimo 5 m), golpea tres veces en 4 m durante 0,5 s y arrastra hasta un jugador enemigo junto a él; los inmunes a movimiento forzado no son arrastrados.
- **Furia del Cielo** (E del arco de cristal): apunta al suelo. Salta, queda indetectable/intocable 3,75 s y el botón pasa a **Flecha Celeste** (COMBO repetible): apunta al suelo para disparar rayos de área; tras 3,5 s la habilidad pasa a su enfriamiento de 25 s.
- **Enlace de almas** (E del bastón de naturaleza avaloniano): pulsa E y haz clic en un primer objetivo (aliado o enemigo, o tú mismo); vuelve a pulsar E antes de 8 s y elige el segundo. Se dibuja un haz azul entre ambos durante 5 s. Dos aliados comparten daño (50 %) y curación (75 %); aliado + enemigo redirigen 10 % del daño del aliado al enemigo y 50 % de la curación del enemigo al aliado; dos enemigos se infligen 10 % del daño recibido.

### Cambiaformas
- Elige un bastón de cambiaformas T7 en el editor (rama «Bastón de cambiaformas»), o usa las plantillas Pantera/Oso. En forma humana la E es la transformación (`SHAPESHIFT_PANTERA`, etc.).
- Al transformarte se sustituyen tus estadísticas y habilidades Q/W/E por las de la forma (E vuelve a humano) y se añaden sus pasivas; la salud y la energía conservan su proporción. La duración es la del cliente (pantera 12 s, oso 30 s, hombre lobo 20 s, etc.); puedes revertir antes con la E de la forma.
- El panel inferior muestra «Forma: … · N s restantes» y la etiqueta de la ficha en el campo usa el nombre de la forma. Los enfriamientos humanos siguen descontando durante la transformación.

Nota: el manual dentro de la app tiene estas mismas secciones resumidas en «Jefes PvE» y «Combos y formas».

## 17. Zonas de aviso (telegráfico)

Algunas habilidades de área de los equipos enemigos marcan la zona donde van a aplicar su efecto/daño antes de hacerlo:

- **Qué se ve**: un círculo, cono o línea de peligro (rojo para el equipo Rojo/IA, azul para el Azul) con el nombre de la habilidad, un relleno translúcido que avanza hacia el impacto y un aro interior que se encoge hasta el centro. Las zonas se dibujan bajo las unidades y encima del terreno.
- **Cuándo impacta**: el efecto y el daño se resuelven en `impactAt` (el aviso dura como mínimo 1,0 s; si el hechizo tiene `hitdelay` mayor, dura `hitdelay + 0,1 s`). Al impactar se recalculan los objetivos: **solo las unidades que sigan dentro de la zona (o del sector/línea) reciben el efecto**; las que hayan salido se libran. Si el lanzador muere antes del impacto, la zona se desvanece.
- **Qué habilidades se marcan**: hechizos dañinos o de control con un área numérica identificable (círculo de 2–16 m, cono de hasta 36 m, línea de hasta 40 m y 0,5–8 m de ancho) o con `effectarearadius` raíz de 2–12 m. Se excluyen canalizaciones, dash, arrastre, teletransporte, proyectiles, enlaces, combos y transformaciones. Ejemplos: barridos y rayo del Constructor avaloniano, aliento/ruptura/cola de Azaryon, golpe sísmico del Jefe de guerra, ataque de cola/petrificación/purga/fuego purificador del Basilisco, golpe partidor de Sir Bedivere, rayo del cielo de la Archimaga y descarga de energía del Constructor.
- **A qué equipos**: en las batallas locales contra IA y jefes se marcan las habilidades del equipo Rojo (IA/jefe). En PvP online se marcan las de ambos jugadores (cada uno puede reaccionar a las áreas del rival). En replays se conserva la configuración de zonas de aviso.
- **Cómo reaccionar**: en tiempo real, ordena mover a las unidades fuera del círculo o detrás del lanzador en conos/líneas; en por turnos, prepara una orden de movimiento en el mismo turno en que aparece el aviso (si el impacto cae en el turno siguiente, la zona permanece visible durante la planificación). Los hechizos de lanzamiento largo muestran primero el aro de casteo en el lanzador y después la zona de aviso.
- **Relevancia táctica**: las habilidades auto-centradas (golpe sísmico, aliento, cola) se esquivan alejándose del jefe; las dirigidas a suelo (rayo, petrificación, fuego purificador) se esquivan saliendo de la marca; en conos y líneas conviene moverse perpendicularmente o detrás del lanzador.

## 18. Pruebas automáticas de batallas y balance

### Desde la aplicación
En la portada o en la sala de preparación pulsa **Pruebas automáticas**. Elige:
- **Rápida** (1 semilla, batallas de hasta 60 s, jefes 20vBoss y 10vBoss, ronda por turnos de 45 s).
- **Estándar** (2 semillas, batallas PvP de hasta 120 s, jefes 20vBoss/10vBoss/5vBoss, ronda por turnos de 60 s).
- **Jefes** (1 semilla, 120 s, autopiloto): **Auditar jefes** simula los 8 jefes en 5vBoss, 10vBoss y 20vBoss, separa victorias del jugador (matando al jefe), victorias del jefe y timeouts, y marca cada encuentro como equilibrado o fuera de la banda objetivo (30–70 % de victorias del jugador y ≤30 % de timeouts).

Pulsa **Ejecutar batería** o **Auditar jefes**. Se ejecutan batallas IA vs IA con semillas deterministas: plantillas ZvZ A vs B alternando lados en 5v5, 10v10 y 20v20; los 8 jefes en los tamaños indicados (equipo jugador con IA normal frente al jefe); y una batalla por turnos (PvP 5v5 y 20vBoss contra Constructor) para comprobar la regla de una acción por unidad y turno. La tabla muestra por enfrentamiento: batallas, victorias A/B/empates, % A, duración media, daño y curación medios, avisos y errores; la auditoría de jefes muestra Jug./Jefe/Timeout, % del jugador, vida restante del jefe, duración y estado. El resumen indica si la batería es correcta y puedes descargar el informe completo en JSON o en texto.

### Por consola
```bash
npm run sim          # batería por defecto (PvP 5/10/20 en Paso de las Tierras Altas + jefes 20vBoss/10vBoss)
npm run sim:quick    # ~24 batallas en ~1 s (incluye turnos y jefes 20vBoss/5vBoss)
npm run sim:check    # versión estricta para CI: falla si hay errores o avisos
npm run sim:full     # 5 semillas, 5 mapas, jefes 1/5/10/20, turnos, --strict
npm run sim:boss     # auditoría de jefes: 8 jefes × 1/5/10/20 × 5 semillas (~11 s)
npm run sim:boss:quick # atajo: 1 semilla, 120 s, jefes 5v y 20v
npm run sim:boss:check # auditoría con --strict: falla si algún encuentro no está equilibrado
node scripts/balance.mjs --help        # todas las opciones de la batería general
node scripts/boss-balance.mjs --help   # todas las opciones de la auditoría de jefes
```

Opciones destacadas de `scripts/balance.mjs`: `--battles N`, `--bossBattles N`, `--pvpDuration S`, `--bossDuration S`, `--modes 5v5,10v10,20v20`, `--maps all`, `--bossSizes 1,5,10,20`, `--bosses all|azaryon,construct,...`, `--turns`, `--turnBattles N`, `--turnDuration S`, `--pvpTelegraph both|b|none`, `--minDelay S`, `--seed N`, `--json informe.json`, `--jsonOnly`, `--strict`. Código de salida 0 si no hay errores, 1 si hay errores (o avisos con `--strict`) y 2 si los argumentos son inválidos.

Cada batalla se valida automáticamente: termina dentro del límite, resultado presente, tiempo y métricas finitos, salud/posiciones/daño válidos, duración máxima respetada; en turnos se comprueba que la planificación no muta el mundo, que no hay órdenes duplicadas por unidad y que ninguna unidad lanza más de una habilidad en la ventana del turno. Se emite un aviso si una batalla no registra daño. El detalle técnico y ejemplos de salida están en `docs/BALANCE.md`.

## 19. Tipos de objetivo, casteo y canalización

### Habilidades de suelo vs habilidades de objetivo
- **Suelo (área)**: el hechizo se lanza sobre un punto del terreno y afecta a todo lo que esté dentro de su área (círculo, cono o línea). El botón de habilidad muestra la etiqueta `SUELO` y el tooltip indica el radio, p. ej. «Suelo · área 3,5 m». Al apuntar, la vista previa muestra el círculo en el punto del clic (recortado al alcance) o el cono/línea desde tu unidad hacia el cursor; el clic izquierdo en cualquier punto del terreno (no hace falta una unidad) lanza la habilidad. Ejemplos: Lluvia de flechas, Temblor sísmico, Explosión de llamas, Prisión glacial, Orbe arcano, Agujero negro, la mayoría de habilidades de jefes de área.
- **Objetivo de unidad**: el hechizo debe lanzarse sobre una unidad concreta. El botón muestra `ENEM.` (objetivo enemigo; p. ej. Corte mortal, Tiro mortal, Rayo de hielo), `ALIADO` (p. ej. Curación generosa), `PROPIA` (instantánea sobre uno mismo; p. ej. Flechas explosivas), `CUALQ.` (cualquier unidad, aliada o enemiga: Enlace de almas, Atadura móvil, Marca de sacrificio, Intercambio, Carga de escudo, Sombra interior, Imitar, Defensa dinámica, Prisión glacial, Explosión de llamas) o `DERRIB.` (aliado derribado con aro dorado, para Resurrección). Al apuntar, la unidad bajo el cursor se resalta con un aro y esquinas (gris si está fuera de alcance) y, si el hechizo tiene área alrededor del objetivo, se dibuja también ese radio. Un clic en el suelo vacío no lanza la habilidad.
- La etiqueta del botón, el tooltip («Tipo: …»), el aviso de apuntado y la vista previa del editor muestran siempre esta distinción. Los nombres de objetivo se basan en los datos del cliente (`@target`: `ground`, `enemy`, `friend…`, `self`, `all`/`allplayers`/`other` que permiten cualquier unidad, `knockeddownfriendplayer` para derribados).

### Tiempo de casteo vs canalización
- **Instantánea**: sin tiempo de casteo ni canalización; el efecto se aplica en el momento (el tooltip indica «Instantánea»).
- **Casteo**: la habilidad tarda `@castingtime` segundos en lanzarse; sobre la unidad aparece una **barra amarilla** que se llena. Al completarse se ejecuta el efecto. El tooltip muestra «Casteo 1,2 s», «Casteo 1,5 s», etc. Ejemplos: Corte mortal (0,4 s) y muchas habilidades de jefes (barridos 1,2 s, petrificación 2 s, Furia del Cielo del Dragón 7 s).
- **Canalización**: la habilidad tiene `channelingspell` y aplica sus efectos por pulsos durante un tiempo (p. ej. `@effectcount` pulsos cada `@effectinterval` s). Sobre la unidad aparece una **barra azul segmentada** con una marca por pulso y el resto de pulsos se muestra en el inspector («Canalizando … · N pulsos»). El tooltip muestra «Canalización · 4 pulsos cada 0,5 s». Algunas habilidades tienen primero casteo y después canalización (p. ej. Artillería de fuego: Casteo 1,5 s + Canalización · 3 pulsos cada 1,5 s): el tooltip lo indica como «Casteo … + Canalización · …».
- Mientras una unidad está casteando o canalizando, sus botones de habilidad aparecen bloqueados y no puede iniciar otra habilidad.

### Movimiento, coste y fin de la canalización
- **Orden de movimiento, ataque o ataque-movimiento** sobre una unidad que está casteando o canalizando sin `allowmovement`: la habilidad se cancela inmediatamente; si era un casteo no llega a ejecutarse y si era una canalización dejan de aplicarse los pulsos restantes. Se muestra un aviso flotante («Se interrumpió la canalización/casteo de …: movimiento»), un destello naranja y una línea en el registro de combate.
- **Canalizaciones con movimiento (`channelingspell.allowmovement: true`)**: habilidades como Torbellino, Descarga ártica, Rayo protector, Rayo sagrado, Lluvia de estrellas o Bloque de hielo permiten mover la unidad mientras siguen canalizando; los pulsos continúan aplicándose y los botones de habilidad permanecen bloqueados hasta que termina. El tooltip de estas habilidades no muestra «Se interrumpe al moverse».
- **Desplazamiento forzado** (empuje, tirón, arrastre, teletransporte de otro efecto): si la posición de la unidad cambia durante un casteo o una canalización estática, se interrumpe. Estar simplemente cerca de un aliado que se cruza no cuenta como movimiento y no interrumpe (la separación de unidades no desplaza a quien está casteando).
- **Aturdimiento o silencio**: interrumpen casteos y canalizaciones («aturdimiento» / «silencio» en el registro), salvo las habilidades con `castablewhenstunned` o `castablewhensilenced` (p. ej. poción de limpieza, Purificación, Bloque de hielo), que pueden lanzarse y mantenerse bajo ese CC.
- **Detener (`S`), mantener (`H`) o morir** también cancelan la habilidad en curso.
- **Coste de energía por pulso**: si el nodo de canalización define `energyusage`, cada pulso descuenta esa energía (absoluta, o fracción de la energía máxima si `energyusageisrelative` es `true`, con la reducción de coste de la unidad). Si la unidad no tiene energía suficiente para un pulso, la canalización se interrumpe.
- **Fin de la canalización**: al completarse se ejecuta `endeffect` (con su objetivo `endeffecttarget`: el lanzador, el objetivo de la canalización o el área). Al cancelar o interrumpir se ejecuta también, salvo que `cancelpreventsendeffects` o `interruptpreventsendeffects` sean `true`. Ejemplos: Torbellino ejecuta su limpieza de velocidad al terminar, Marca de sacrificio arrastra al objetivo si la canalización se completa pero no si se cancela, y Forma etérea retira su aura al terminar (`TRANSLUCENT_REMOVE_AURA`).
- En **tiempo real** puedes cancelar un casteo/canalización haciendo clic derecho para mover a la unidad (salvo canalizaciones con `allowmovement`). En **por turnos**, recuerda que solo hay una acción por unidad y turno: no puedes combinar una habilidad con una orden de movimiento en el mismo turno, pero si una canalización sigue activa de un turno anterior puedes preparar una orden de movimiento en el siguiente turno para cancelarla (se aplica al inicio de la resolución y la interrumpe antes de que avance). Un jefe que esté casteando/canalizando al planificar no prepara otra acción ese turno.

## 20. Tiempos de habilidad: enfriamiento, casteo y canalización

El simulador usa los campos del cliente y los mide en ticks fijos de 0,05 s (las pruebas `tests/timings.test.ts` verifican cada caso en batallas simuladas).

### Enfriamiento (cooldown)
- Se toma de `@recastdelay` del hechizo. **Un 0 explícito significa sin enfriamiento**: Flecha ígnea (Fire Bolt, 0,8 s de casteo), Fragmento de hielo (Ice Shard, 1,2 s de casteo), Proyectil inestable (0,8 s), Imitar, Golpe desgarrador, Escudo sagrado, etc. Solo están limitadas por su tiempo de casteo, coste de energía y el bloqueo de una habilidad por tick/unidad.
- El enfriamiento **empieza al activar la habilidad** (al iniciar el casteo o la canalización) y sigue descontando durante el casteo y la canalización. Ejemplo: Artillería de fuego (casteo 1,5 s + canalización 3,0 s, enfriamiento 15 s) puede volver a lanzarse 15 s después de pulsarla (quedan 10,5 s al terminar la canalización).
- La reducción de enfriamiento (CDR) se aplica con la fórmula del cliente: `efectivo = base × (1 − CDR) = base / (1 + CDR/(1 − CDR))`, con CDR en tanto por uno y tope 99,9 %.
- Habilidades con ventana de combinación (`multispell`): durante la ventana la tecla sigue disponible (`recastdelay` base); si se encadena el siguiente hechizo se aplica el enfriamiento de ese seguimiento; si la ventana caduca sin encadenar se aplica el enfriamiento de castigo (`timeoutcooldown`). Ejemplos: Disparo rápido (ventana 4 s, base 10 s, castigo 6 s, seguimiento 15 s), Escudo sagrado (ventana 4 s, castigo 21 s), Golpe desgarrador (base 0, castigo 0, tercer golpe 6 s).
- El tooltip de la barra de habilidades y la vista previa del editor muestran el enfriamiento efectivo con tu CDR y, en habilidades con combo, la ventana y el enfriamiento de castigo. Los jefes usan el enfriamiento adaptado de su ficha.

### Tiempo de casteo
- Es `@castingtime` del cliente, reducido linealmente por la reducción de tiempo de casteo de la unidad: `efectivo = castingtime × (1 − reducción)`. La barra amarilla sobre la unidad avanza en ticks de 0,05 s y el efecto se ejecuta exactamente al completar el último tick (p. ej. Corte mortal 0,4 s = 8 ticks; con 25 % de reducción, 0,3 s = 6 ticks).
- Si la unidad se mueve, es desplazada, aturdida o silenciada antes de completar el casteo, se interrumpe y no se aplica el efecto.
- Si una habilidad tiene casteo y después canalización (p. ej. Artillería de fuego: 1,5 s + 3,0 s; Cien puñetazos: 0,5 s + 2,5 s; Motor divino: 0,7 s + 2,6 s), el tiempo total hasta el fin de la canalización es la suma de ambos.

### Tiempo de canalización
- El nodo `channelingspell` define `@effectcount` (número de pulsos), `@effectinterval` (segundos entre pulsos) y `@initialeffectinterval` (retardo hasta el primer pulso). La duración total es la fórmula del cliente:

  `duración = initialeffectinterval + (effectcount − 1) × effectinterval`

  Contrastado con All Things Albion: Rayo de hielo 10 pulsos × 0,3 s = **2,7 s**; Lluvia de flechas 4 × 0,5 s = **1,5 s**; Artillería de fuego 3 × 1,5 s = **3,0 s**; Temblor sísmico 0,4 + 6 × 0,2 = **1,6 s**; El vacío 5 × 1 s = **4,0 s**; Descarga ártica 0,2 + 5 × 0,4 = **2,2 s**; Rayo fortalecedor 19 × 0,25 = **4,75 s**; Rayo sagrado 7 × 0,5 s = **3,0 s**; Muro de viento 7 × 1 s = **6,0 s**; Disparo automático 6 × 0,3 s = **1,5 s**; Cien puñetazos 6 × 0,5 s = **2,5 s**.
- El primer pulso se aplica en `initialeffectinterval` (inmediato al iniciar la canalización si es 0) y el último exactamente al agotarse la duración; en ese momento termina la canalización. La barra azul sobre la unidad tiene una marca por pulso y el inspector muestra los pulsos restantes y los segundos que quedan.
- **Pulsos condicionales**: el motor evalúa `IfChannelTick` (número de pulso 1-based): Temblor sísmico golpea en los pulsos 1, 3 y 7 (0,4 s, 0,8 s y 1,6 s), igual que su descripción (tiempos de canalización 0,4 | 0,8 | 1,6 s).
- **Áreas ligadas a la canalización**: Muro de viento, El vacío y Cien puñetazos crean su área una vez al iniciar la canalización y sus propios nodos (`pulsingspell`, buffos) gestionan la repetición. Cien puñetazos pulsa su cono 10 veces cada 0,25 s.
- **Retardo de impacto (`hitdelay` del nodo de canal)**: en Lluvia de flechas cada ráfaga se lanza cada 0,5 s pero impacta 0,5 s después: con una canalización de 1,5 s los impactos ocurren en 0,5, 1,0, 1,5 y 2,0 s; la última ráfaga cae después de terminar la canalización. Si la canalización se interrumpe, los pulsos ya lanzados siguen su cuenta atrás.
- **Coste y fin de canalización**: cada pulso consume `@energyusage` (o su fracción máxima si es relativo); sin energía se interrumpe. Al terminar se ejecuta `@endeffect` según `cancelpreventsendeffects`/`interruptpreventsendeffects` (ver §19).
- En las canalizaciones sin `@allowmovement`, moverse, ser desplazada, aturdida o silenciada la interrumpe igual que un casteo; con `@allowmovement: true` puede seguir canalizando mientras se mueve. El aturdimiento/silencio solo la interrumpe si la habilidad no declara `castablewhenstunned`/`castablewhensilenced`.
- En **por turnos** el reloj solo avanza durante los 40 ticks (2,0 s) de resolución: una canalización de 2,7 s iniciada en el turno 1 aplica los pulsos de 0 a 1,8 s dentro del turno 1 (en 2,0 s simulados aún le quedan 0,7 s y 3 pulsos), sigue activa durante la planificación del turno 2 sin consumir tiempo y termina en el turno 2 a los 0,7 s de resolución (2,7 s acumulados); el enfriamiento de 15 s queda en 13 s tras el turno 1 y en 11 s tras el turno 2 (4,0 s simulados).
- **Cómo verificarlo**: `npm test` incluye `tests/timings.test.ts` (mediciones tick a tick de casteo, canalización, pulsos, retardo de impacto, enfriamiento, CDR, reducción de casteo y rondas por turnos), `npm run sim:check`/`npm run sim` ejecutan batallas automáticas reales y `npm run e2e:features` / `e2e:turns` comprueban la interfaz en Chrome.


## 20. Autopiloto táctico y perfiles de comportamiento

> Guía ampliada con recetas paso a paso, ejemplos, escuadrones y solución de problemas: [`AUTOPILOT.md`](AUTOPILOT.md) · Perfiles de ejemplo validados: [`examples/autopilot-profiles.json`](examples/autopilot-profiles.json) · Ejemplo de escuadrones: [`examples/squads-example.json`](examples/squads-example.json).

### Qué es
- Cada unidad tiene un **modo de control** (`Auto` o `Manual`) y un **perfil de comportamiento**. Por defecto todas las unidades arrancan en **Auto** con el perfil de su rol (el tutorial de ejemplo empieza en Manual para que la guía tenga sentido; se puede activar Auto cuando quieras).
- En modo Auto, el controlador táctico (`src/engine/autopilot.ts`) emite los mismos comandos deterministas que un jugador: mover, atacar, atacar-mover, lanzar habilidades Q/W/E/D/R/F/1, mantener, postura y prioridad. Solo usa información visible del mundo, sin aleatoriedad, y registra sus órdenes en el motor (compatibles con replays, turnos y online).

### Elegir Auto/Manual e intervenir
- **Sala**: cada tarjeta muestra **Auto/Manual** y el selector de perfil; el botón **Desactivar autopiloto** pasa todas las ranuras del equipo a Manual y **Activar autopiloto** las devuelve a Auto.
- **Batalla**: en la ficha de unidad, **Control** (Auto/Manual) y **Perfil** se aplican a las unidades seleccionadas. `G` alterna Manual/Auto sobre la selección. El roster y la tarjeta al pasar el ratón muestran `AUTO`/`MAN` y el perfil activo.
- **Orden manual**: si una unidad en Auto recibe una orden manual (mover, atacar, atacar-mover, habilidad, parar, mantener, postura o prioridad), pasa automáticamente a Manual para que el autopiloto no sobrescriba tu decisión; el aviso añade «Control manual». Después puedes volver a Auto con el selector o `G`.
- **Perfil en caliente**: cambiar el perfil de una unidad no altera su modo Auto/Manual; se aplica desde el siguiente tick/plan de turno. El cambio se registra como comando `behavior` y queda en el registro, la línea de tiempo (marcador ⚙) y los replays.

### Perfiles integrados
- **Tanque**: vanguardia, prioriza sanadores enemigos, usa áreas con varios enemigos, aguanta con escudos/defensivas y se retira por debajo del 30 % de vida.
- **Sanador**: retaguardia, cura al aliado más herido o crítico (umbral 88 % / 60 %), usa áreas si procede y se retira si le presionan.
- **DPS a distancia**: retaguardia, prioriza objetivos con menos salud, kites al 45 % de su alcance y esquiva telegraphs.
- **DPS cuerpo a cuerpo**: vanguardia agresiva, prioriza sanadores enemigos y encadena dash/CC.
- **Soporte**: escolta al grupo/sanadores, usa buffs/escudos/control y áreas.

### Editor de perfiles y reglas avanzadas
- Pulsa **Perfiles** en la cabecera de cualquier equipo editable de la sala. A la izquierda aparecen los perfiles integrados (solo lectura) y los personalizados; a la derecha el editor.
- **Nuevo** crea un perfil personalizado; **Duplicar como personalizado** copia un integrado o personalizado para editarlo; **Eliminar** borra un personalizado; **Descartar** descarta un borrador.
- Datos básicos editables: nombre, rol base, postura, prioridad, posicionamiento (delante, detrás, mantener, escoltar), poción si vida ≤ %, retirada si vida < %, curación si vida del aliado < %, curación crítica, mínimo de enemigos para AoE, kiteo (% del alcance), usar habilidades, esquivar telegraphs y ranuras de habilidad permitidas (Q/W/E/D/R/F/1).
- **Reglas avanzadas**: añade reglas con **Añadir regla**. Cada regla tiene etiqueta, casilla «Activa», condición (`Siempre`, vida propia %, energía propia %, vida del aliado más herido %, tiempo de combate, enemigos en rango con radio en metros, aliados en rango, % de aliados/enemigos vivos, % de habilidades clave listas propias, % de habilidades clave listas del escuadrón o distancia al ancla) con operador `<`, `<=`, `>`, `>=` o `==` y valor, y acciones opcionales que sobrescriben postura, prioridad, posicionamiento, uso de habilidades, esquiva, retirada, poción, curación, mínimo AoE o kiteo. Las reglas se evalúan en orden sobre el perfil base; solo las activas que se cumplen se aplican.
- Los perfiles personalizados se guardan en `localStorage` (`albion-zvz-behaviors-v1`) y se incluyen como instantánea en los equipos guardados y en los replays, de modo que siguen funcionando aunque el perfil se edite o elimine después. Los equipos antiguos sin comportamientos se alinean con los perfiles por rol.

### Escuadrones, anclas y ciclo de kiteo por cooldowns

- Cada equipo se divide en hasta **4 escuadrones** (`1`–`4`); cada uno tiene su propio centro, líder (primera unidad viva), posicionamiento, kiteo, retirada y % de habilidades clave listas. En 20v20 puedes hacer dos grupos de kiteo independientes (ranuras 1–10 y 11–20).
- Cada tarjeta de ranura de la sala tiene selectores **Escuadrón** y **Ancla**: sin ancla, centro del escuadrón, seguir a una unidad concreta (con número de ranura) o punto fijo (X/Y), siempre con **radio** en metros. Si la unidad sale del radio, el autopiloto prioriza volver al ancla; si la unidad ancla muere, se usa el siguiente tanque o sanador del escuadrón y luego su centro. En batalla tienes los mismos selectores **Escuadrón / Ancla** en la ficha de la unidad seleccionada y el comando `behavior` resultante se graba en replays y online.
- El botón **Escuadrones** de la cabecera del equipo abre el editor por escuadrón: nombre, activar ciclo de kiteo, retirarse si habilidades clave listas < %, volver a cargar si listas ≥ %, % agrupado mínimo, radio de reagrupamiento, tiempo máximo reagrupando y habilidades clave monitorizadas (Q/W/E/D/R/F/1).
- **Director determinista**: en cada tick calcula `readyPct` y `groupedPct`; en *Cargando* pasa a *Reagrupando* por debajo del umbral de retirada; en *Reagrupando* todo el escuadrón se mueve junto hacia un punto fijo de reagrupamiento cercano (1,5–3,5 m detrás del centro, lejos del enemigo) sin lanzar habilidades y vuelve a *Cargando* cuando se alcanza el umbral de carga y el agrupamiento mínimo (o vence el tiempo máximo). El punto fijo evita que el repliegue se alargue indefinidamente y facilita volver a avanzar. Las transiciones se registran en log y timeline (🛡) y se ven en la barra superior (azul izquierda / rojo derecha).
- Los escuadrones, anclas y ciclos se guardan con el equipo (biblioteca local), los replays y las salas online; el comparador A/B también los respeta.

### Cada modo
- **Tiempo real local**: tu equipo y el rival (IA) usan el autopiloto para sus unidades Auto; los jefes usan su IA propia y el tutorial usa la IA fácil. Puedes pausar, acelerar 2× e intervenir cuando quieras.
- **Por turnos**: al finalizar el turno, las unidades Auto reciben una acción planificada según su perfil; las unidades con orden manual o cambio a Manual en la cola quedan excluidas del plan automático. Los comandos de comportamiento no consumen la acción del turno y se aplican antes que las acciones.
- **PvP online**: cada cliente ejecuta el autopiloto de su lado y añade sus órdenes a la trama lockstep (tiempo real) o al plan de turno (WEGO). El servidor valida y retransmite también los comportamientos iniciales; ambos clientes aplican las mismas órdenes y cambios de comportamiento.
- **Replays**: se guardan los comportamientos iniciales (perfiles y modos) y los comandos `behavior`/órdenes del autopiloto; la reproducción solo reaplica lo grabado, sin ejecutar autopiloto nuevo, y produce el mismo resultado.
- **Comparador A/B**: usa el autopiloto táctico con los perfiles, modos Auto/Manual y escuadrones/anclas de ambos equipos; útil para enfrentar composiciones y programas de comportamiento.
