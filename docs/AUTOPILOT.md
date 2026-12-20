# Guía del autopiloto táctico

Cómo funciona la IA automática de batalla de Albion ZvZ RTS y cómo configurar el comportamiento de cada jugador con perfiles, reglas avanzadas y recetas listas para usar.

> Versión documentada: **0.7.x**. Si solo quieres jugar, el resumen es: **todas las unidades empiezan en Auto**, puedes cambiar cualquiera a Manual o cambiar su perfil en cualquier momento, y la tecla **`G`** alterna Manual/Auto sobre la selección. En la sala y en batalla puedes además asignar **escuadrones**, **anclas** («mantenerse cerca de X») y un **ciclo de kiteo por cooldowns** por escuadrón; la batalla de ejemplo 20v20 lo demuestra en acción.

## Índice

1. [Inicio en 30 segundos](#1-inicio-en-30-segundos)
2. [Conceptos: Auto, Manual y perfil](#2-conceptos-auto-manual-y-perfil)
3. [Perfiles integrados](#3-perfiles-integrados)
4. [Cómo decide el autopiloto](#4-cómo-decide-el-autopiloto)
5. [Editor de perfiles](#5-editor-de-perfiles)
6. [Reglas avanzadas: condiciones y acciones](#6-reglas-avanzadas-condiciones-y-acciones)
7. [Recetas de configuración](#7-recetas-de-configuración)
8. [Simulaciones, comparador, turnos, online y replays](#8-simulaciones-comparador-turnos-online-y-replays)
9. [Esquema JSON y ejemplos](#9-esquema-json-y-ejemplos)
10. [Solución de problemas y buenas prácticas](#10-solución-de-problemas-y-buenas-prácticas)
11. [Escuadrones, anclas y ciclo de kiteo por cooldowns](#11-escuadrones-anclas-y-ciclo-de-kiteo-por-cooldowns)

---

## 1. Inicio en 30 segundos

1. En **Preparar batalla contra la IA**, elige formato, mapa, objetivo y ritmo. Cada equipo tiene una tarjeta por ranura con botón **Auto / Manual** y selector de perfil. Por defecto todas están en **Auto** con el perfil de su rol.
2. Si quieres una simulación sin tocar nada, pulsa **Iniciar batalla contra la IA** o **Iniciar encuentro contra el jefe**: las unidades jugarán solas. Puedes pausar (`Espacio`) y acelerar a `2×`.
3. Para intervenir en mitad de la batalla, selecciona unidades y usa la ficha inferior:
   - **Control**: `Auto` o `Manual`. Atajo **`G`** sobre la selección.
   - **Perfil**: cambia el comportamiento sin cambiar el modo Auto/Manual.
4. Si una unidad en Auto recibe una orden manual (mover, atacar, atacar-mover, lanzar habilidad, parar, mantener, postura o prioridad), pasa automáticamente a **Manual** y el aviso muestra «Control manual». Devuélvela a Auto cuando quieras.
5. Para crear tu propio comportamiento, pulsa **Perfiles** en la cabecera de cualquier equipo de la sala y duplica un perfil integrado o crea uno nuevo.

**Importante:** la **Batalla de ejemplo** empieza con tu equipo en Manual para que la guía interactiva tenga sentido; puedes activar Auto con `G` o con la ficha de unidad si quieres.

---

## 2. Conceptos: Auto, Manual y perfil

| Concepto | Significado |
| --- | --- |
| **Auto** | La unidad recibe órdenes automáticas deterministas del controlador táctico según su perfil, unas 4 veces por segundo de simulación (0,24 s; primera decisión a los 0,15 s). |
| **Manual** | El autopiloto no emite órdenes para esa unidad; obedece tus órdenes manuales (y el comportamiento normal de autoataque del motor RTS si se queda sin órdenes). |
| **Perfil** | Conjunto de reglas de comportamiento: rol, postura, prioridad de objetivo, posicionamiento, umbrales, habilidades permitidas y reglas avanzadas. |
| **Perfil integrado** | Los 5 perfiles por rol (solo lectura). Se pueden duplicar como personalizados. |
| **Perfil personalizado** | Perfil editable que se guarda en `localStorage` (`albion-zvz-behaviors-v1`) y viaja con los equipos guardados y replays. |

- **Por defecto:** todas las unidades de todos los modos están en **Auto**; el tutorial es la única excepción (Manual al empezar). Los jefes PvE no usan perfiles de jugador: los controla su propia IA (`BossAIController`).
- **Guardado con el equipo:** cada ranura tiene `{ mode, profileId, profile }`. Los equipos guardados y los replays incluyen una instantánea del perfil, así que un replay o un equipo cargado sigue funcionando aunque luego edites o borres el perfil personalizado.
- **Determinismo:** el autopiloto no usa aleatoriedad ni información oculta; sus decisiones solo dependen del estado visible del mundo y del perfil. Genera comandos normales (`move`, `attack`, `attackMove`, `cast`, `stop`, `hold`, `stance`, `priority`) y comandos `behavior`, todos registrados en `World`.

---

## 3. Perfiles integrados

Se eligen automáticamente a partir del arma/armadura de la unidad y se pueden sustituir por cualquier otro perfil por ranura.

| Perfil | Rol | Postura | Prioridad | Posición | Poción | Retirada | Curar si vida < | Crítica | AoE mín. | Kiteo | Esquiva |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Tanque** | Tanque | Defensiva | Sanador enemigo | Delante | 45 % | 30 % | 82 % | 60 % | 2 | 0 % | Sí |
| **Sanador** | Sanador | Defensiva | Más cercano | Detrás | 45 % | 35 % | 88 % | 60 % | 2 | 40 %* | Sí |
| **DPS a distancia** | DPS distancia | Defensiva | Menos salud | Detrás | 45 % | 25 % | 82 % | 60 % | 1 | 45 % | Sí |
| **DPS cuerpo a cuerpo** | DPS melee | Agresiva | Sanador enemigo | Delante | 45 % | 25 % | 82 % | 60 % | 1 | 0 % | Sí |
| **Soporte** | Soporte | Defensiva | Menos salud | Escoltar | 45 % | 25 % | 82 % | 60 % | 2 | 38 % | Sí |

- Todos usan habilidades (`useAbilities: true`), permiten las 7 ranuras (`q`, `w`, `e`, `head`, `armor`, `shoes`, `potion`) y no tienen reglas avanzadas por defecto.
- `*` En el **Sanador** el campo Kiteo no se usa para calcular el retroceso: el sanador mantiene retaguardia fija (3,2 m detrás del centro del grupo) y se aparta si un enemigo se acerca a menos de 5,5 m. El campo Kiteo afecta a los demás roles (DPS y soporte) cuando están en posición Detrás o Escoltar.
- `head` = tecla **D** (activa del casco), `armor` = tecla **R** (activa del pecho), `shoes` = tecla **F** (activas de botas), `potion` = tecla **1**.

---

## 4. Cómo decide el autopiloto

Por cada unidad en Auto, en cada decisión (cada ~0,24 s de simulación, salvo mientras la unidad está casteando/canalizando):

1. **Evalúa sus reglas avanzadas** en orden sobre el perfil base y obtiene el comportamiento efectivo para ese instante.
2. **Ajusta postura/prioridad** si el comportamiento efectivo difiere de la postura/prioridad actual de la unidad (emite comandos `stance`/`priority`).
3. **Esquiva zonas de aviso enemigas** (si `dodgeTelegraphs` está activo): si una zona circular, en cono o en línea del equipo rival va a impactar sobre la unidad, emite una orden de movimiento para salir fuera (1,35 m más allá del borde). Tiene prioridad sobre atacar o lanzar habilidades.
4. **Bebe poción** si `useAbilities` y la ranura `potion` están activas, y la vida propia es ≤ `potionHpPct` y la poción está lista.
5. Ejecuta la rutina de **sanador** o de **combatiente**:
   - **Sanador**: prueba habilidades en orden `e, w, q, head, armor, shoes` (solo las permitidas y listas). Cura/apunta a un aliado en rango por debajo de `healThresholdPct`, eligiendo primero al que esté por debajo de `healCriticalPct`. Las habilidades de suelo se lanzan sobre el aliado herido; si no hay nadie herido y hay enemigos cerca, puede usar áreas ofensivas si se cumple `minEnemiesForAoe`. También intenta resurrección si hay un aliado derribado resucitable. Después se mueve a retaguardia; si la vida cae por debajo de `retreatHpPct` y hay enemigos a ≤10 m, retrocede hacia el grupo (o mantiene posición si `positioning: hold`).
   - **Combatiente** (tanque, DPS distancia, DPS melee, soporte): prueba habilidades en orden `e, w, q, head, armor, shoes`. Las defensivas `armor`/`shoes`/`head` se intentan cuando hay enemigos a ≤11 m (o el tanque tiene su objetivo a ≤12 m). Las habilidades de suelo ofensivas se usan buscando un grupo de enemigos dentro de alcance: con `minEnemiesForAoe > 1` exige al menos ese número de enemigos a ≤4 m del punto objetivo; con `1` vale cualquier objetivo. Las de aliado buscan al aliado más herido por debajo de `healThresholdPct`.
   - **Selección de objetivo** según `priority`: `nearest` (más cercano), `lowestHp` (menor porcentaje de vida), `healer` (sanador enemigo si existe; si no, el más cercano), `boss` (jefe si existe; si no, el enemigo con más daño acumulado). Los empates se resuelven por id para mantener el determinismo.
   - **Movimiento**: en `hold` no persigue ni se desplaza (emite `hold`; sí puede lanzar habilidades y autoataques dentro de rango). Si la vida cae por debajo de `retreatHpPct` y hay enemigos cerca (≤11 m; ≤10 m sanador) se retira hacia un punto alejado del enemigo alrededor del centro del grupo, salvo que esté en `hold`. Los roles con posición `back`/`escort` y `kiteRangePct > 0` retroceden si el enemigo más cercano está a menos de `max(3,5 m, alcance de ataque × kiteRangePct / 100)`; el soporte en `escort` también se coloca alrededor del centro de los sanadores aliados. Si no, persigue/ataca a su objetivo (con pathfinding del motor).
6. Los comandos de `stance`/`priority`/`behavior` **no consumen la acción del turno** en modo por turnos; las órdenes de movimiento/ataque/lanzamiento sí respetan la regla de una acción por unidad y turno.

**Notas clave**

- Si `useAbilities: false`, la unidad no lanza habilidades ni poción; solo se mueve y autoataquea. Las casillas de ranuras (`Q`, `W`, `E`, `D`, `R`, `F`, `1`) permiten desactivar habilidades concretas.
- La esquiva de telegráficos solo considera zonas activas del equipo contrario; las de tu equipo se ignoran.
- Todo es determinista: misma semilla + mismos comandos/perfiles ⇒ mismo resultado.

---

## 5. Editor de perfiles

En la sala de preparación, pulsa **Perfiles** en la cabecera de un equipo editable:

1. **Selecciona** un perfil de la lista izquierda. Los integrados son solo lectura; los personalizados se editan.
2. **Nuevo** crea un perfil personalizado; **Duplicar como personalizado** copia el perfil seleccionado; **Eliminar** borra un personalizado; **Descartar** sale de un borrador.
3. Edita los **Datos básicos** y, si quieres, añade **Reglas avanzadas** con **Añadir regla**.
4. Pulsa **Guardar perfil / Guardar cambios**. El perfil se guarda en este navegador y se actualiza en las ranuras que ya lo usaban.

| Campo | Clave JSON | Rango / valores | Efecto |
| --- | --- | --- | --- |
| Nombre | `name` | 1–64 caracteres | Nombre mostrado en selectores y avisos |
| Rol base | `role` | `tank`, `healer`, `ranged`, `melee`, `support` | Rutina base (sanador o combatiente) y valores por defecto |
| Postura | `stance` | `aggressive`, `defensive`, `hold` | Agresiva persigue si está libre; Defensiva solo responde cerca; Mantener no persigue |
| Prioridad | `priority` | `nearest`, `lowestHp`, `healer`, `boss` | Objetivo preferido por el controlador |
| Posicionamiento | `positioning` | `front`, `back`, `hold`, `escort` | Delante, detrás, mantener o escoltar al grupo/sanadores |
| Poción si vida ≤ | `potionHpPct` | 0–100 % | Umbral para beber poción (0 desactiva) |
| Retirada si vida < | `retreatHpPct` | 0–100 % | Vida bajo la cual se retira (0 desactiva) |
| Curar aliados si vida < | `healThresholdPct` | 0–100 % | Umbral para curar/escudar aliados |
| Cura crítica si vida < | `healCriticalPct` | 0–100 % | Prioriza al aliado más grave por debajo de este umbral |
| Mín. enemigos para AoE | `minEnemiesForAoe` | 1–10 | Con `>1`, las habilidades de suelo ofensivas exigen ese número de enemigos agrupados |
| Kiteo (retroceso) al | `kiteRangePct` | 0–100 % del alcance | Retrocede si el enemigo está más cerca de ese porcentaje del alcance (roles no sanadores) |
| Usar habilidades | `useAbilities` | sí/no | Si es «No», solo mueve y autoataquea (sin poción) |
| Esquivar telegraphs | `dodgeTelegraphs` | sí/no | Esquiva zonas de aviso enemigas |
| Ranuras de habilidad | `abilityKeys` | `q,w,e,head,armor,shoes,potion`: booleanos | Permite o bloquea cada ranura |

Los valores numéricos se limitan a los rangos anteriores al guardar; los nombres se recortan a 64 caracteres y se admiten hasta 24 reglas por perfil. Los perfiles integrados no se pueden sobrescribir: hay que duplicarlos como personalizados.

---

## 6. Reglas avanzadas: condiciones y acciones

Cada regla tiene:

- **Etiqueta** (texto libre) y casilla **Activa**.
- **Condición**: `Si` métrica + (radio en metros si aplica) + operador (`<`, `<=`, `>`, `>=`, `==`) + valor. La métrica `Siempre` no necesita operador/valor.
- **Acciones**: cualquier combinación de campos; los que se dejan en «Sin cambio» o vacíos no se tocan.

| Métrica (clave JSON) | Qué mide |
| --- | --- |
| `always` | Siempre verdadera (útil para valores fijos o reglas iniciales) |
| `selfHpPct` | Vida propia en % de la vida máxima efectiva |
| `selfEnergyPct` | Energía propia en % |
| `lowestAllyHpPct` | Vida en % del aliado vivo más herido (incluye la propia unidad) |
| `timeSec` | Tiempo de combate simulado en segundos |
| `enemiesInRange` + `range` | Número de enemigos a los que se puede apuntar dentro del radio (por defecto 8 m) |
| `alliesInRange` + `range` | Número de aliados vivos distintos de la propia unidad dentro del radio (por defecto 8 m) |
| `alliesAlivePct` | Porcentaje de unidades del equipo propio que siguen vivas |
| `enemiesAlivePct` | Porcentaje de unidades del equipo contrario que siguen vivas |
| `selfCoreReadyPct` | % de habilidades clave propias listas (`coreKeys` del ciclo de kiteo del escuadrón; por defecto Q/W/E) |
| `squadReadyPct` | % agregado de habilidades clave listas de todas las unidades vivas del escuadrón |
| `anchorDist` | Distancia en metros hasta el ancla actual de la unidad (0 si no tiene ancla) |

| Acción (clave JSON) | Valores | Efecto |
| --- | --- | --- |
| Cambiar postura | `stance`: Agresiva / Defensiva / Mantener | Sobrescribe la postura efectiva |
| Cambiar prioridad | `priority`: Más cercano / Menos salud / Sanador enemigo / Jefe-héroe | Sobrescribe la prioridad efectiva |
| Cambiar posición | `positioning`: Delante / Detrás / Mantener / Escoltar | Sobrescribe el posicionamiento |
| Habilidades | `useAbilities`: Usar / No usar | Activa o desactiva habilidades y poción |
| Esquivar telegraphs | `dodgeTelegraphs`: Sí / No | Activa o desactiva la esquiva de zonas enemigas |
| Retirada si vida < | `retreatHpPct`: 0–100 | Nuevo umbral de retirada |
| Poción si vida ≤ | `potionHpPct`: 0–100 | Nuevo umbral de poción |
| Curar si vida < | `healThresholdPct`: 0–100 | Nuevo umbral de curación/escudo |
| Mín. enemigos AoE | `minEnemiesForAoe`: 1–10 | Nuevo mínimo para áreas |
| Kiteo (%) | `kiteRangePct`: 0–100 | Nuevo porcentaje de kiteo |

**Orden de evaluación:** las reglas están ordenadas de arriba abajo y se evalúan todas las activas en ese orden; las que se cumplen aplican sus acciones sobre el resultado de las anteriores. Los campos que una regla no define conservan el valor que ya tenían (perfil base o regla previa). Ejemplo: si la regla 1 pone `positioning: escort` y la regla 2 (posterior y también cierta) solo cambia `priority: boss`, el resultado final es `positioning: escort` + `priority: boss`.

**Ejemplo de dos reglas excluyentes por vida:** «Si vida propia >= 60 → Mantener posición» y «Si vida propia < 60 → Delante» permite alternar entre esperar y avanzar según la salud. Para cambios por tiempo, una regla «Si tiempo < 10 → Mantener» deja de aplicarse a partir de 10 s y vuelve el comportamiento base.

---

## 7. Recetas de configuración

Todas se crean desde **Perfiles → Duplicar como personalizado** (o **Nuevo**), ajustando los campos y añadiendo reglas. Los mismos perfiles están en [`docs/examples/autopilot-profiles.json`](examples/autopilot-profiles.json) como referencia JSON válida.

### 7.1 Tanque iniciador con retirada preventiva

**Para qué:** un tanque que inicia el combate pero se repliega antes de morir para no regalar la baja.

- **Base:** duplica **Tanque** → nombre `Tanque iniciador`.
- **Ajustes:** postura Defensiva, prioridad Sanador enemigo, posición Delante, poción 45 %, retirada 35 %, AoE mínimo 2, todas las habilidades, esquivar Sí.
- **Regla 1 — «Retirada preventiva al 45 %»:** si **Vida propia (%) < 45** → **Posicionamiento: Detrás**, **Retirada si vida < 55**, **Postura: Defensiva**.
- **Resultado:** al bajar de 45 % de vida se repliega hacia el grupo y se cura/aguanta desde retaguardia; al recuperarse por encima de 45 % vuelve a vanguardia. Si prefieres que se quede clavado en el sitio en vez de retroceder, usa **Posicionamiento: Mantener** y **Postura: Mantener**.

### 7.2 Sanador de escuadrón con ahorro de energía y pánico

**Para qué:** priorizar curar y no quedarse sin energía en peleas largas.

- **Base:** duplica **Sanador** → nombre `Sanador de escuadrón`.
- **Ajustes:** postura Defensiva, prioridad Más cercano, posición Detrás, poción 50 %, retirada 35 %, curar si vida < 90 %, crítica 65 %, AoE mínimo 2, todas las habilidades, esquivar Sí.
- **Regla 1 — «Ahorro de energía»:** si **Energía propia (%) < 20** → **Habilidades: No usar**. Al regenerarse por encima de 20 % vuelve a curar/lanzar.
- **Regla 2 — «Pánico»:** si **Vida propia (%) < 45** → **Retirada si vida < 60**. Con enemigos a ≤10 m retrocede hacia el grupo.
- **Regla 3 — «Fase final»:** si **Tiempo de combate (s) >= 45** → **Prioridad: Sanador enemigo**.

### 7.3 DPS a distancia kiter con fases

**Para qué:** mantener distancia, castigar objetivos débiles y aumentar la seguridad cuando le presionan.

- **Base:** duplica **DPS a distancia** → nombre `Hostigador`.
- **Ajustes:** postura Defensiva, prioridad Menos salud, posición Detrás, poción 50 %, retirada 30 %, AoE mínimo 2, kiteo 50 %, todas las habilidades, esquivar Sí.
- **Regla 1 — «Kitear más al 55 % de vida»:** si **Vida propia (%) < 55** → **Kiteo (%): 75**, **Retirada si vida < 50**.
- **Regla 2 — «Doble área con 3 enemigos cerca»:** si **Enemigos en rango ≥ 3** con **radio 8 m** → **Mín. enemigos AoE: 3**.
- **Regla 3 — «Foco sanador desde 25 s»:** si **Tiempo de combate (s) >= 25** → **Prioridad: Sanador enemigo**.

### 7.4 Asesino de sanadores con peeling

**Para qué:** eliminar sanadores enemigos y volver a proteger al grupo cuando está muy dañado.

- **Base:** duplica **DPS cuerpo a cuerpo** → nombre `Asesino de sanadores`.
- **Ajustes:** postura Agresiva, prioridad Sanador enemigo, posición Delante, poción 45 %, retirada 25 %, AoE mínimo 1, kiteo 0 %, todas las habilidades, esquivar Sí.
- **Regla 1 — «Peeling si el equipo está herido»:** si **Vida del aliado más herido (%) < 45** → **Posición: Escoltar al grupo**, **Prioridad: Más cercano**.
- **Regla 2 — «Foco al más peligroso en fase tardía»:** si **Tiempo de combate (s) >= 40** → **Prioridad: Jefe / héroe**.
- **Nota de orden:** si ambas reglas se cumplen a la vez, la regla 2 solo cambia la prioridad; el posicionamiento sigue siendo Escoltar porque la regla 2 no lo modifica.

### 7.5 Soporte escolta de sanadores

**Para qué:** mantener buffs/escudos cerca de los sanadores y dosificar la energía.

- **Base:** duplica **Soporte** → nombre `Escolta de sanadores`.
- **Ajustes:** postura Defensiva, prioridad Menos salud, posición Escoltar al grupo, poción 45 %, retirada 30 %, curar si vida < 85 %, AoE mínimo 2, kiteo 40 %, todas las habilidades, esquivar Sí.
- **Regla 1 — «Ahorro de energía»:** si **Energía propia (%) < 15** → **Habilidades: No usar**.
- **Regla 2 — «Área si hay 3 enemigos cerca»:** si **Enemigos en rango ≥ 3** con **radio 8 m** → **Mín. enemigos AoE: 3**.
- **Regla 3 — «Protección del grupo»:** si **Vida del aliado más herido (%) < 50** → **Posición: Escoltar al grupo**, **Retirada si vida < 45**.

### 7.6 Tanque con espera táctica y foco final

**Para qué:** esperar unos segundos antes de entrar (por ejemplo, para dejar que el equipo se coloque) y luego priorizar al enemigo más peligroso en el tramo final.

- **Base:** duplica **Tanque** → nombre `Tanque con espera`.
- **Ajustes:** postura Defensiva, prioridad Sanador enemigo, posición Delante, poción 45 %, retirada 30 %, AoE mínimo 2, todas las habilidades, esquivar Sí.
- **Regla 1 — «Esperar señal (10 s)»:** si **Tiempo de combate (s) < 10** → **Posición: Mantener posición**, **Postura: Mantener**.
- **Regla 2 — «Foco final»:** si **Tiempo de combate (s) >= 60** → **Prioridad: Jefe / héroe**.
- **Resultado:** durante los primeros 10 s el tanque no persigue (aunque puede lanzar habilidades si hay enemigos en rango); al llegar a 10 s comienza a avanzar y perseguir con su perfil base. A partir de 60 s prioriza al jefe o al enemigo con más daño acumulado.

### 7.7 Otras configuraciones útiles

| Quiero… | Configuración |
| --- | --- |
| **Unidad que solo autoataquea** | Perfil con `useAbilities: false` (o desmarca todas las ranuras) y posición Delante/Detrás según rol |
| **Médico que nunca persigue** | Sanador con Posición **Mantener**; seguirá curando y lanzando habilidades en rango, pero no se moverá |
| **DPS que no use habilidades de área** | Desmarca `q`/`w`/`e` según corresponda o sube **Mín. enemigos AoE** a 3–4; las habilidades de objetivo único siguen funcionando |
| **Unidad que se retire y vuelva sola** | Regla por `selfHpPct`: al bajar de X % cambia a **Posición: Detrás** y sube **Retirada**; al superar X % se desactiva la regla y vuelve la posición base |
| **Que no esquive nunca** | Desmarca **Esquivar zonas de aviso enemigas** en el perfil |
| **Que un jugador no juegue en una simulación** | Pásalo a **Manual** en la sala; no recibirá órdenes del autopiloto (útil para comparar 4 vs 5) |
| **Simulación totalmente automática** | Deja todos los equipos en **Auto** y pulsa iniciar batalla; pausa/2× según necesites |

---

## 8. Simulaciones, comparador, turnos, online y replays

### Simulación local (tiempo real)

1. Configura perfiles y modos Auto/Manual por ranura en Azul y Rojo.
2. Pulsa **Iniciar batalla contra la IA**. Las unidades Auto de ambos equipos juegan solas; puedes pausar con `Espacio`, cambiar a `2×`, abrir el resumen/línea de tiempo o intervenir cuando quieras.
3. Cualquier orden manual a una unidad Auto la pasa a Manual. Puedes devolverla a Auto con `G` o con el selector **Control**.

### Comparador A/B con autopiloto

- En la sala pulsa **Comparar A/B**. Se enfrentan tus equipos Azul (A) y Rojo (B) con el **autopiloto táctico**, usando exactamente los perfiles y modos Auto/Manual configurados en cada ranura (si una unidad está en Manual, permanece inactiva).
- Elige **3, 5, 10 o 20 semillas** (hasta 120 s por batalla; también respeta el objetivo de la sala).
- Obtendrás victorias/empates, medias ± desviación de daño/DPS/curación/HPS/recibido/DTPS, supervivientes, supervivencia, tiempo medio de muerte, lanzamientos, overheal, escudos, significancia aproximada e informe CSV/JSON.
- Para comparar dos comportamientos (por ejemplo, `Tanque iniciador` vs `Tanque` clásico), guarda dos equipos o cambia el perfil de una ranura y repite la simulación con las mismas semillas base.

### Por turnos WEGO

- En planificación, las unidades Auto generan su acción de turno según su perfil al finalizar el turno; las que tengan una orden manual preparada o un cambio a **Manual** en la cola quedan excluidas del plan automático.
- Si cambias una unidad a **Auto** durante la planificación, su plan de turno se calculará con el perfil nuevo.
- Los cambios de comportamiento/postura/prioridad no consumen la acción del turno; mover, atacar, atacar-mover o lanzar sí (una acción por unidad y turno).

### PvP online

- En la sala online, cada jugador configura sus modos/perfiles (por defecto Auto) y pulsa **Guardar equipo**; los comportamientos iniciales viajan al servidor y al rival.
- En **tiempo real**, cada cliente ejecuta el autopiloto de su propio lado y añade sus órdenes a la trama lockstep de cada turno. En **por turnos**, el plan del autopiloto se añade a la trama enviada al finalizar el turno.
- Los cambios de perfil o Auto/Manual en mitad de la partida viajan como comandos `behavior` y se aplican en ambos clientes en el mismo orden; una orden manual pasa la unidad a Manual en tu lado y se comunica como comando normal.

### Replays

- Al terminar una partida local se guarda el replay con los comportamientos iniciales (modo, perfil y regla) y todas las órdenes, incluidas las generadas por el autopiloto y los comandos `behavior`.
- Al reproducir no se ejecuta autopiloto nuevo: solo se reaplican las órdenes grabadas. Puedes pausar, cambiar velocidad, usar el deslizador o saltar a marcadores (los cambios de comportamiento aparecen como **⚙** en la línea de tiempo).

---

## 9. Esquema JSON y ejemplos

El archivo [`docs/examples/autopilot-profiles.json`](examples/autopilot-profiles.json) contiene los perfiles de las recetas anteriores con este formato:

```json
{
  "format": "albion-zvz-autopilot-examples",
  "version": 1,
  "profiles": [
    {
      "id": "custom:example-tanque-iniciador",
      "name": "Tanque iniciador",
      "description": "Tanque que se repliega por debajo del 45 % de vida.",
      "builtin": false,
      "role": "tank",
      "stance": "defensive",
      "priority": "healer",
      "positioning": "front",
      "useAbilities": true,
      "abilityKeys": { "q": true, "w": true, "e": true, "head": true, "armor": true, "shoes": true, "potion": true },
      "minEnemiesForAoe": 2,
      "kiteRangePct": 0,
      "retreatHpPct": 35,
      "potionHpPct": 45,
      "healThresholdPct": 82,
      "healCriticalPct": 60,
      "dodgeTelegraphs": true,
      "rules": [
        {
          "id": "rule:example-tank-retreat",
          "label": "Retirada preventiva al 45 %",
          "enabled": true,
          "condition": { "metric": "selfHpPct", "op": "<", "value": 45 },
          "action": { "positioning": "back", "retreatHpPct": 55, "stance": "defensive" }
        }
      ]
    }
  ]
}
```

- `UnitBehaviorConfig` (lo que se guarda por ranura de equipo) es `{ "mode": "auto" | "manual", "profileId": "tank" | "custom:…", "profile": { … }, "squadId": "1".."4", "anchor": { "kind": "none" | "squad" | "unit" | "point", "radius": 8, … } }`.
- La batalla de ejemplo 20v20 de escuadrones está documentada en [`docs/examples/squads-example.json`](examples/squads-example.json) y se abre desde **Batalla de ejemplo → Ejemplo de kiteo**.
- `BehaviorProfile` es el objeto del ejemplo; `id` de perfiles personalizados empieza por `custom:` y `builtin` es `false`.
- Los archivos de ejemplo son **documentación de referencia**: no hay botón de importación/exportación de perfiles en la interfaz; replica los valores en **Perfiles** o utilízalos como base para scripts/pruebas. El test `tests/autopilot.test.ts` valida que todos los perfiles de ejemplo son coherentes con el motor.

---

## 10. Solución de problemas y buenas prácticas

| Problema | Causa probable | Solución |
| --- | --- | --- |
| La unidad no se mueve | Está en **Manual** o en posición **Mantener** | Cambia a **Auto** o cambia Posicionamiento a Delante/Detrás/Escoltar |
| La unidad no lanza habilidades | `Habilidades: No usar`, ranuras desmarcadas, sin energía, en enfriamiento o casteando | Revisa el perfil, las casillas de habilidad y la energía; espera al enfriamiento |
| El sanador no cura | Umbral `Curar aliados si vida <` demasiado bajo, aliados fuera de rango o sin energía | Sube el umbral (p. ej. 88–90 %) y revisa la posición |
| El DPS no usa un área | `Mín. enemigos AoE` mayor que los enemigos agrupados | Baja el mínimo a 1–2 o usa una regla por `enemiesInRange` |
| La unidad se queda quieta al empezar | Regla con `timeSec < N` y Posición Mantener | Revisa el orden/condiciones de las reglas |
| La unidad no vuelve a su posición original | Una regla sigue cumpliéndose o no hay condición inversa | Añade/ordena reglas excluyentes o usa una condición por vida/tiempo |
| Un perfil editado no cambia una batalla en curso | La batalla en curso usa la instantánea del perfil con la que empezó | Termina u reinicia la batalla; los cambios del editor aplican a la sala y a nuevas batallas |
| El perfil personalizado no aparece en otro navegador | Los perfiles se guardan en `localStorage` de ese navegador | Vuelve a crearlo, cárgalo desde un equipo guardado con ese perfil o desde un replay que lo incluya |

**Buenas prácticas**

- Define primero un perfil base claro (rol, postura, prioridad, posición) y añade solo las reglas necesarias.
- Mantén las reglas pocas y legibles; recuerda que las posteriores sobrescriben campos de las anteriores y las no definidas se conservan.
- Para comportamientos reactivos usa `selfHpPct`/`lowestAllyHpPct`; para fases usa `timeSec`; para agrupar uso de AoE usa `enemiesInRange`.
- Prueba los cambios con el **Comparador A/B** usando las mismas semillas y guarda el equipo si te gusta el resultado.
- Si una unidad debe hacer algo muy puntual, pásala a Manual, da la orden y devuélvela a Auto; o edita su perfil si quieres que lo haga siempre.

---

## 11. Escuadrones, anclas y ciclo de kiteo por cooldowns

Esta capa amplía el autopiloto para combates grandes (10v10/20v20): divide cada equipo en hasta **4 escuadrones** con centro, líder, anclas y ciclo de kiteo propios. Lo tienes en la sala (botón **Escuadrones** y controles por tarjeta) y en vivo durante la batalla (selectores **Escuadrón / Ancla** en la ficha y barra superior con la vida y el estado de los escuadrones azules a la izquierda y rojos a la derecha).

### 11.1 Escuadrones (`squadId`)

- Cada ranura pertenece a un escuadrón `1`–`4` (por defecto `1`). En la tarjeta de cada ranura de la sala eliges su **Escuadrón** y el ancla; en la ficha de batalla puedes cambiarlo en caliente (comando `behavior` con `squadId`, registrado en replays y online).
- Cada escuadrón tiene su propio **centro** (media de sus unidades vivas), **líder** (primera unidad viva en orden de ranura) y **porcentaje de habilidades clave listas** (`squadReadyPct`).
- El posicionamiento Delante/Detrás/Escoltar, el kiteo, la retirada y el reagrupamiento del autopiloto se calculan respecto al centro del **escuadrón**, no al de todo el equipo. Con un solo escuadrón (por defecto) coincide con el centro del equipo.
- En 20v20 puedes tener dos grupos de kiteo independientes (ranuras 1–10 = escuadrón 1, 11–20 = escuadrón 2): cada uno se repliega y vuelve a cargar con sus propios cooldowns.

### 11.2 Ancla: «mantenerse cerca de X» (`anchor`)

Cada ranura puede configurar un ancla con su **radio máximo** en metros:

| Tipo (`kind`) | Ancla | Uso |
| --- | --- | --- |
| `none` | Sin ancla | Comportamiento normal (por defecto) |
| `squad` | Centro del escuadrón | Mantener al tanque/líder cerca del bloque |
| `unit` | Una unidad concreta de tu equipo (`slot`, 0-based) | DPS/sanadores pegados a su tanque o sanador (p. ej. «A1», «A11») |
| `point` | Coordenadas fijas del mapa (`x`, `y`) | Punto de reunión o zona concreta |

- **Regla de decisión:** si la unidad está a más del `radius` del ancla, el autopiloto **prioriza volver** hacia ella (emite `move` hacia el ancla, con pathfinding) y pospone ataque/habilidades hasta estar dentro. Dentro del radio actúa según su perfil.
- **Reserva determinista:** si el ancla es una unidad y muere, se usa el siguiente **tanque** vivo del escuadrón, si no un **sanador**, y si no el **centro del escuadrón**. La ficha muestra «(reserva)» cuando aplica.
- La distancia al ancla está disponible en reglas avanzadas con la métrica `anchorDist` (por ejemplo «si `anchorDist > 10` → postura Agresiva»).
- En sala y batalla puedes cambiar ancla, unidad seguida, punto o radio en caliente; se emite como comando `behavior` (`anchor`, `anchorRadius`).

### 11.3 Ciclo de kiteo del escuadrón (cooldowns)

En **Escuadrones → Guardar escuadrones** configuras por escuadrón:

| Campo | Clave JSON | Efecto |
| --- | --- | --- |
| Nombre | `name` | Nombre visible en HUD, sala y timeline |
| Activar ciclo | `enabled` | Activa el director de escuadrón (por defecto desactivado) |
| Retirarse si listas < | `retreatBelowPct` | % de habilidades clave listas por debajo del cual el escuadrón pasa a **Reagrupando** |
| Volver a cargar si listas ≥ | `engageAbovePct` | % de habilidades clave listas necesario para volver a **Cargando** (junto con el agrupamiento) |
| Agrupados mínimos para cargar | `regroupPct` | % de unidades vivas dentro del radio de reagrupamiento respecto al líder |
| Radio de reagrupamiento | `rallyRadius` | Radio en metros alrededor del líder usado para medir agrupamiento y marcar el círculo en el campo |
| Tiempo máx. reagrupando | `maxRetreatSec` | Vuelve a cargar pasado este tiempo aunque no se cumpla el umbral (0 = sin límite) |
| Habilidades clave | `coreKeys` | Ranuras (`q,w,e,head,armor,shoes,potion`) cuyos enfriamientos se monitorizan; por defecto `q,w,e` |

**Director determinista (en `World.step`):**

1. Calcula `readyPct` = habilidades clave listas / habilidades clave disponibles del escuadrón y `groupedPct` = % de unidades vivas a ≤ `rallyRadius` del líder.
2. En **Cargando** (`engage`): si `readyPct < retreatBelowPct`, pasa todo el escuadrón a **Reagrupando** (`regroup`).
3. En **Reagrupando**: todas las unidades Auto del escuadrón se mueven juntas hacia un **punto fijo de reagrupamiento** calculado una sola vez al iniciar el repliegue (entre 1,5 y 3,5 m detrás del centro, en dirección opuesta al enemigo) y **sin lanzar habilidades** (sí pueden esquivar telegraphs y beber poción); al llegar se quedan en `hold` esperando. Así no retroceden indefinidamente y la vuelta a cargar cuesta poco. Vuelve a **Cargando** si `readyPct >= engageAbovePct` **y** `groupedPct >= regroupPct`, o si se agota `maxRetreatSec`.
4. Cada transición registra log, evento de timeline **🛡** (`kind: 'squad'`) y se refleja en el HUD; al ser estado del mundo determinista funciona igual en tiempo real, turnos, replays, online y comparador A/B.

### 11.4 Cómo usarlo en la interfaz

- **Sala:** cada tarjeta de ranura añade los selectores **Escuadrón** y **Ancla** (con unidad seguida, punto X/Y y radio si aplica). El botón **Escuadrones** de la cabecera del equipo abre el editor de nombres, umbrales, radio, tiempo y habilidades clave. Todo se guarda con el equipo, la biblioteca local, los replays y la sala online.
- **Batalla:** en la **barra superior** verás a la **izquierda los escuadrones azules y a la derecha los rojos**, todos a la vez, con su **barra de vida**, vivos, `%` de vida, estado (`Cargando` / `Reagrupando`), `% listas` y `% agrupados` (el tooltip muestra nombre completo, líder y umbrales). En el campo se dibuja el círculo de reagrupamiento del líder. En la ficha de la unidad seleccionada tienes **Escuadrón** y **Ancla** en caliente; el roster muestra `E2` para escuadrones distintos de 1.
- **Guía interactiva:** desde la portada pulsa **Batalla de ejemplo → Ejemplo de kiteo** (tiempo real o por turnos). Es un 20v20 con dos escuadrones por bando (Alfa en ranuras 1–10, Bravo en 11–20): el tanque de cada bloque es el ancla de su escuadrón, todos los demás lo siguen a ≤7 m y el ciclo de kiteo se activa con Q/W/E. La guía te pide seleccionar una unidad, mirar el HUD, observar una retirada y la vuelta a cargar, y probar a cambiar Ancla/Escuadrón/Control en caliente (`G` alterna Auto/Manual).

### 11.5 Reglas de ejemplo con cooldowns y ancla

En [`docs/examples/autopilot-profiles.json`](examples/autopilot-profiles.json) se incluyen dos perfiles nuevos:

- **Kiter de escuadrón:** `selfCoreReadyPct <= 34` → kiteo al 80 % y retirada al 65 %; `squadReadyPct < 50` → posición Detrás y kiteo 70 %.
- **Tanque anclado al escuadrón:** `anchorDist > 10` → posición Delante, postura Agresiva y retirada al 45 %.

```json
{
  "squadId": "1",
  "anchor": { "kind": "unit", "slot": 0, "radius": 7 },
  "squad": {
    "id": "1",
    "name": "Escuadrón Alfa (kiteo)",
    "kiteCycle": {
      "enabled": true,
      "retreatBelowPct": 66,
      "engageAbovePct": 95,
      "regroupPct": 80,
      "rallyRadius": 7,
      "maxRetreatSec": 10,
      "coreKeys": ["q", "w", "e"]
    }
  }
}
```

La batalla de ejemplo completa (ranuras, anclas y ciclos de ambos escuadrones) está en [`docs/examples/squads-example.json`](examples/squads-example.json) y se valida con `tests/squad.test.ts`, que también comprueba que el ejemplo 20v20 es determinista y genera transiciones de reagrupamiento y nueva carga.
