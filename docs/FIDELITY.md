# Fidelidad del simulador

Objetivo: reproducir las reglas de combate de Albion Online que importan para preparar una composición ZvZ y para enfrentarse a los jefes PvE, usando los datos del cliente y dejando explícito qué está simulado de forma fiel y qué es una aproximación.

Fuentes de reglas y datos (todas del commit fijado en `data/lock.json`, `d277a5cf8a` del 2026-11-26):

- Fórmulas de escalado, resistencia, curación y CC: [All Things Albion — Game mechanics](https://allthingsalbion.com/en/mechanics/) contrastado con `spells.json`, `items.json` y `gamedata.json`.
- Tabla de resiliencia por foco, repetición decreciente de CC, escalado de buffs activos y healing sickness: `gamedata.json` (`PlayerFocusFire`, `CrowdControlDiminishingReturns`, `ActiveBuffScaling`, `PlayerHealingSickness`, `AoeEscalation`).
- Jefes PvE: `mobs.json` (fichas T8, `dangerstate elite`, IA y lista de hechizos).
- Cambiaformas: `transformations.json` (estadísticas `*scaled` y listas de hechizos por forma) y la lista de hechizos de los bastones T7 en `items.json`.

## 1. Estadísticas de objetos y build

- Los objetos se eligen a **T7, enchantment 0, calidad Normal**. Los artefactos mantienen su `@itempower` (1025, 1050, 1075, 1100).
- Los valores brutos de `items.json` son valores base a IP 0. Se aplica:

```
pool = baseGlobal × share[ranura]
mostrado = (base + pool) × crecimiento^(IP/100) − pool
```

  - Armadura / resistencia mágica: base 100, crecimiento 1,03 por 100 IP. Solo el pecho aporta la parte principal (`share` 1,0 en pecho).
  - Resistencia a CC: base 100, crecimiento 1,0564. Pecho `share` 1,0 y ciertos offhands (escudos 0,6; talismán avaloniano 1,8; antorcha de llamazul −1,2; barrera inquebrantable 0,6 + 0,125 de energía).
  - Salud máxima: base 1200, crecimiento 1,06. Cabeza 0,25 / pecho 0,5 / botas 0,25; totem primario 0,25.
  - Energía máxima: base 120, crecimiento 1,0918. Cabeza 0,5 / pecho 0,25 / botas 0,15; capa 0,10; libro 0,15; ojo de secretos 0,5; barrera inquebrantable 0,125.
- El arma aporta salud plana (`@hitpointsmax`) que no escala con el pool y no regenera.
- Regeneración: `1 %/s` de la salud mostrada × (1 + `hitpointsregenerationbonus`); `1,25 %/s` de la energía × (1 + `energyregenerationbonus`). Es una aproximación del comportamiento fuera de combate del cliente.
- Autotataque: `attackdamage` bruto × `crecimiento^(IP/100)`, sin poder de habilidad. Crecimiento 1,0825 para armas a una mano, 1,0918 para dos manos y armaduras. Velocidad = `attackspeed` modificada por buffs; alcance = `attackrange`.
- Poder de habilidad: el del arma (`@abilitypower`, p. ej. 138 espada, 120 bastones/arcos) o 100 para armaduras, casco, botas y offhands. Las pociones/comidas usan sus valores ya finales para el tier.

## 2. Fórmulas de habilidad

```
Daño/escudo/energía = base × poderHabilidad/100 × crecimientoDaño^(IP/100)
Curación            = base × (poderHabilidad/100 × crecimientoDaño^(IP/100))^0,663445601
Puntos de resistencia (armadura, res. mágica, res. CC) =
    coeficiente × 200 × (poderHabilidad/100 × crecimientoDaño^(IP/100))^0,336554399
CC (stun, root, silence, etc.) =
    base × poderHabilidad/100 × crecimientoCC^(IP/100) × 0,7
```

Crecimientos: daño 1,0825 (armas a una mano) / 1,0918 (dos manos y armaduras); CC 1,0474 / 1,0564. Los slows conservan la duración indicada y no escalan con IP.

### Mitigación y modificadores

- Físico: `× 100 / (100 + armadura)`; mágico: `× 100 / (100 + resistencia mágica)`; verdadero: sin mitigación por resistencia.
- Bonus del atacante: `+%` de daño de habilidad o ataque según tipo, `bonusdamagevsplayers`, acotado a [−80 %, +300 %].
- Defensa del objetivo: `bonusdefensevsplayers` se convierte con `x/(1+x)` y reduce el daño recibido.
- Escudos absorben antes de salud; el daño a escudo cuenta como daño realizado.
- Los golpes se redondean hacia abajo tras aplicar resistencia/defensa.

### Resiliencia por foco (focus fire)

- Ventana de 10 s y efecto de 5 s (configurable en `gamedata.json`).
- Se cuentan atacantes **distintos** que han golpeado al objetivo en los últimos 10 s, incluyendo el golpe actual.
- Con 2+ atacantes se aplica la fila de `PlayerFocusFire.attackers` con `count <= número de atacantes` (melee o ranged según `attacktype` del arma atacante).
- La penetración de armadura de tela (15 %) y `focusfireprotectionpenetration` reducen la resiliencia en esa fracción: `reducción = base × (1 − penetración)`.
- El daño de reflejo o redirigido por Enlace de almas no genera resiliencia.

### Escalado de AoE

- Si una habilidad de área golpea a varios objetivos y el nodo define `targetcountvaluebonusfactor` (o es un área directa), se aplica `1 + factor × min(7, objetivos − 1)`. El valor por defecto es 0,08 (8 % por objetivo adicional, hasta +56 % con 8 objetivos), coherente con el escalado del cliente.
- El mismo factor se aplica a daño y curación de área.

### Resistencia y repetición decreciente de CC

- Primero `100 / (100 + resistencia a CC)`.
- Después la reducción por tipo: cada segundo de CC aplicado suma `typefactor` (0,30 para stun/root/silence/slow/forcedmovement/polymorph; 0,08 para knockback) con techo 0,80. La reducción decae desde el final del último CC de ese tipo a `0,80 / decreaseTime` por segundo (0,16/s en stun/root/silence, 0,08/s en slow/knockback).
- Bonus de duración del lanzador: `1 + bonusccdurationvsplayers` (p. ej. armadura de placas).
- Inmunidades (`cceffectimmunity`, `spellimmunity`, `invincibility`, `untargetable`) bloquean la aplicación o la selección como objetivo.

### Curación

- `curación × (1 + bonus de curación realizada) × (1 + modificador de curación recibida, mínimo −70 %)`.
- Penalización por healing sickness: si 2+ sanadores distintos (armas de naturaleza/sagrado) han curado al objetivo en los últimos 10 s, se aplica el multiplicador `1 − valor` de `HEALINGSICKNESS_n` (máximo 0,70). El cliente usa penalizaciones adicionales por zonas que aquí no se aplican.

## 3. Intérprete de hechizos (`src/engine/world.ts`)

Cada hechizo se ejecuta desde el árbol de datos normalizado (`uniquename`, `applyspell`, `directattributechange`, etc.) con un contexto de caster, fuente de poder, objetivo, dirección y área.

### Soportado de forma fiel / ejecutado

- Objetivo enemigo, aliado, propio, suelo, **cualquier objetivo** (`allunmounted`, para Enlace de almas) y **aliado derribado** (`knockeddownfriendplayer`, para Resurrección); alcance máximo/mínimo, redondeo de punto de lanzamiento y tiempo de lanzamiento con reducción de velocidad de casteo.
- Coste de energía (incluido relativo), enfriamiento base y Cooldown Rate (`x/(1−x)`), cargas iniciales por ranura.
- `applyspell` recursivo (hasta 10 niveles) con condiciones: `not`, `or`, `and`, `IfSpellActive`, `IfConsumeCharges`, `IfOwnHealthPercentage`, `IfTargetHealthPercentage`, `IfOwnEnergyPercentage`, `IfTargetEnergyPercentage`, `IfTargetRange`, `IfChance`, `IfTargetCCEffect`, `IfTargetIsChanneling`, `IfTargetItemTypeEquipped` (tipo de armadura para polimorfo). Condiciones PvE/entorno desconocidas se evalúan como falsas.
- `directattributechange`: daño físico/mágico/verdadero y curas (incluye escalado de área y bonus); cambio de energía.
- `attributechangeovertime`: DoT y HoT con ticks, intervalo y retardo inicial; daño de DoT mitigado en cada tick, curación con bonus de sanador.
- `buffovertime`: velocidad, armadura/resistencias (convertidas a puntos), daño físico/mágico de ataque y habilidad, defensa/daño vs jugadores, duración de CC, curación realizada/recibida, salud/energía máxima porcentual, velocidad de ataque, CDR, reducción de casteo, coste de energía, regeneración. Los slows (`movespeedbonus < 0`) pasan por el sistema de CC.
- `stun`, `root`, `silence`, `cannotattack`, `forcedmovement`, `knockback`, `pull`, `transformed` (polimorfo) con duración escalada, resistencia, DR y desplazamiento.
- `damageshield` (escudo escalado), `reflectdamageactive` (reflejo porcentual), `healonhit` (robo de vida), `invincibility`, `cceffectimmunity`, `spellimmunity`, `interruptcast`, `removeactivespell`, `removeactiveeffects`.
- Entrega: `dash` (con `@endeffect`, p. ej. AIR_RAID_SELF_ROOT), `teleport`, `spelleffectarea` con círculo, cono/arco y línea/rectángulo, áreas circulares superiores (`spellindicationarea`, `directattributechange.effectarearadius`), `pulsingspell`, `channelingspell`, `dummy`/`nop` de área.
- **`multispell` (combos)**: tras un lanzamiento válido se abre la ventana `@timewindow`; volver a pulsar la misma tecla ejecuta `@spell` con su propio coste, lanzamiento y enfriamiento. Si la ventana caduca sin completar el combo se aplica `@timeoutcooldown`. `@autoactivatenextmultispell` auto-lanza el siguiente paso al agotarse la ventana (reintenta hasta caducar si no hay objetivo). `@castableonlyonce: false` mantiene la ventana y permite repetir el seguimiento con el enfriamiento del hechizo (intervalo mínimo 0,5 s si su `recastdelay` es 0). Cadenas encadenadas (un seguimiento con su propio `multispell`) abren una nueva ventana. La IA y el jefe usan el hechizo activo del combo.
- **`applyeffectoneventactive` (eventos activos)**: se registran escuchas por unidad objetivo con evento, hechizo, destinatario (`applyeffecttarget`: `self`, `enemy`, `groundatenemy`, `originalcaster`), duración, número de usos (`@count`), probabilidad (`@applychance`), filtro `@removedspell` y `@castspellas: eventtarget`. Eventos disparados: `AutoAttack`, `DoDirectDamage`, `DoDamage`, `ReceiveDirectDamage`, `ReceiveDamage`, `ReceiveEnemyDamage`, `SpellRemoved`, `SpellRemoved_TerminatedPrematurely`, `CastFinished`, `GotStunned`, `GotRooted`, `GotSlowed`. Las escuchas se consumen por usos, caducan con el tiempo o se eliminan con `removeactivespell`/`removeactiveeffects`. Se limita la recursión a 3 niveles.
- **`nothittablebyothers` / `notselectable`**: estado `untargetable` que impide ser elegido como objetivo o recibir daño de terceros (Furia del Cielo).
- **`resurrect`**: revive a un aliado derribado cuyo `deathAt` esté dentro de `@time` (10 s) con `@restoration` de su salud máxima (30 %); aplica la penalización de no poder volver a ser resucitado (180 s) y conserva la ventana de 10 s.
- **`drag`**: desplazamiento hacia el destino con distancia mínima `@mindistance`, y arrastre de hasta `@maxeffectareatargets` jugadores enemigos a `@dragpositionoffset` del lanzador (Triple patada).
- **`link`**: Enlace de almas con dos objetivos elegidos en dos pulsaciones. Aplica las redirecciones descritas en la descripción oficial de forma aproximada: aliado+aliado 50 % del daño recibido se reparte con el otro y 75 % de la curación recibida se duplica en el otro; aliado+enemigo 10 % del daño del aliado se redirige al enemigo y 50 % de la curación del enemigo al aliado; enemigo+enemigo 10 % del daño recibido se inflige al otro. Duración 5 s o hasta que un extremo muera o se aleje más de 15 m en la creación.
- **`transformation` / `endtransformation`**: cambiaformas propias y polimorfo ofensivo (ver §4).
- Pasivas: buffs estáticos de objeto/arma/capa; eventos `AutoAttack` (`applyeffectoneventpassive`) con probabilidad, cargas (`PASSIVE_AA_STACK`), condiciones de gasto y efectos de daño/CC.

### Adaptado (aprox. 145 hechizos alcanzables)

- `channelingspell`: se aplican los pulsos y buffs internos, pero no la interacción exacta de cancelación por movimiento/standtime ni todos los efectos ligados a canalización.
- `applyeffectoneventpassive`/`removeeffectoneventactive` en combinaciones poco frecuentes, `storetargets` (objetivos guardados para pulsaciones posteriores), `castspellaftermoving`/`castspellafterdistancemoved` (condiciones de movimiento), `chainspell`/`applyrandomspell`, `aura` (áreas persistentes ligadas a la unidad) e `invisibility`/`stealth` (se aplican como estado sin reglas completas de detección), `setcrowdcontroldiminishingreturns`, `cannotreceivehealing`, `healonhitpassive`, `interruptcast` en cadenas complejas.
- Las condiciones de equipo/clase no listadas y los efectos `storespells`/`dummy` complejos se evalúan como falsos o se omiten.

### No soportado / fuera de alcance

- Invocaciones (`spawnmob`), objetos de mundo (`useobject`, `teleporttohome`, `revivefrombleedout`, `coupdegrace`, `restorefocus`, `useamplifiedzergdebuff`, `playertracking`) y ayudantes internos sin mecánica propia (VFX/sonido/animaciones) que no se pueden equipar. **Ningún objeto seleccionable T7 tiene habilidades «No soportadas»**.
- No se simulan monturas, recolección, islas ni estados fuera de combate del mundo abierto.

### Cobertura actual

| Nivel | Hechizos del dataset alcanzable |
| --- | ---: |
| Fiel | 1562 |
| Adaptado | 145 |
| Limitado | 0 |
| No soportado | 124 |
| **Total** | **1831** |

Armas T7 en el simulador: **137** (129 armas de combate + 8 bastones de cambiaformas T7); las 14 herramientas de recolección quedan fuera. Jefes PvE: **8**. Transformaciones: **8**.

## 4. Jefes PvE, cambiaformas y encuentros

### Jefes PvE (`dataset.bosses`)

- 8 jefes curados de `mobs.json` con `tier 8` y `dangerstate elite`: Azaryon, Constructor avaloniano, Capitán caballero avaloniano, Jefe de guerra, Caballero de Morgana, Basilisco de cristal avaloniano, Sir Bedivere y Archimaga avaloniana.
- Estadísticas tomadas de la ficha del mob: `hitpointsmax`, `abilitypower`, `attackdamage`, `attackspeed`, `attackrange`, `attacktype`, `physicalarmor`, `magicresistance`, `crowdcontrolresistance`, `movespeed`, `collisionradius`, `hitpointsregeneration`, `energymax`. El nombre y rol salen de `localization.json` (ES/EN) con etiquetas ES curadas para habilidades sin traducción.
- Habilidades: subconjunto representativo de la IA real del mob (hasta 7 ranuras), con enfriamiento adaptado (`cooldownOverride`). Algunos hechizos de jefe son auxiliares de IA/fase; se eligen variantes que el intérprete puede ejecutar (p. ej. efectos de daño directo del Archimago) y se documenta en `build-data.mjs`. Los jefes con `attacktype: none` no tienen autoataque; el resto conserva su autoataque escalado.
- IA de jefe (`src/engine/bossai.ts`): elige objetivos dentro del alcance de cada habilidad, agrupa objetivos para hechizos de área, lanza habilidades de objetivo propio sobre sí mismo, respeta enfriamientos/energía y mantiene la orden de autoataque. Funciona en tiempo real (intervalo de decisión 0,4 s en fase 1, 0,32 s en fase 2 y 0,24 s en fase 3 para encadenar telegraphs) y por turnos (`planTurn`, hasta 3 lanzamientos por turno).
- Escalado de encuentro (`src/engine/bosses.ts`): el HP y el daño del jefe se multiplican según el tamaño del equipo del jugador: 1vBoss ×0,035 HP / ×0,36 daño; 5vBoss ×0,15 / ×0,6; 10vBoss ×0,32 / ×0,8; 20vBoss ×1 / ×1 (ficha real). Es una adaptación de jugabilidad; la ficha T8 original queda visible en el selector.
- El modo PvE es local contra IA (no está disponible en salas PvP online). La validación del servidor no cambia.
- Aproximaciones: las fases de jefe se modelan por umbrales de salud (70 % y 35 %, `bossPhaseSteps` en `bosses.ts`): refuerzo acumulativo de daño/poder de habilidad (×1,2 y ×1,25), +15 % de reducción de enfriamiento y velocidad, escudo del 6 %/10 % de vida máxima, enfriamientos pendientes a la mitad y decisiones más frecuentes; no se interpretan las condiciones internas del cliente (`IfVariable`, `IfFightDuration`, `IfTotalNumberOfThreatList`) ni se invocan esbirros porque el dataset no incluye mobs de jefe invocables. Los efectos de canalización de jefe (`channelingspell`) usan el intérprete aproximado de canalizaciones.

### Cambiaformas (`dataset.transformations`)

- Los 8 bastones T7 `SHAPESHIFTER` se compilan como armas mágicas a dos manos con sus listas Q/W/E/pasivas humanas de `items.json` y su campo `@transformation`.
- `transformations.json` aporta para cada forma: tipo de ataque, alcance, velocidad de ataque y movimiento, salud/energía/regeneración, armadura, resistencia mágica y a CC, poder de habilidad, bonos de daño de ataque/habilidad y curación, bonificación de duración de CC y radio de colisión (`*scaled`). Se usan tal cual (aprox. T7/T8; no se reescalan por IP).
- Al transformarse: se guardan estadísticas, habilidades, pasivas y radio humanos; se sustituyen por los de la forma (Q/W/E de la forma, E = volver a humano; pasivas de la forma añadidas) usando una fuente de poder de `@abilitypowerscaled`; salud y energía conservan su proporción; se emite un aviso flotante con el nombre de la forma. Los enfriamientos humanos siguen descontando mientras dura la forma.
- La transformación revierte sola al cumplirse `@time` (12 s pantera, 30 s oso, 20 s hombre lobo, etc.) o al lanzar el hechizo `SHAPESHIFT_*_TO_HUMAN`/`SHAPESHIFT_HUMAN`. Al revertir se restauran estadísticas, habilidades y pasivas humanas y se conserva la proporción de salud.
- Polimorfo (`SHAPE_W_POLYMORPH_EFFECT_TRANSFORMATION`): se aproxima con los estados `transformed` (polimorfo: sin ataque ni hechizos), `silence` y `slow −30 %` durante `@time`, ignorando resistencia/CC DR como indica el nodo. No se cambia el modelo ni las habilidades del objetivo.
- Limitación conocida: las animaciones/PVFX y el modelo visual no se reproducen; el retrato de la ficha sigue siendo el bastón. Los `*scaled` de `transformations.json` no tienen variantes por tier.

## 5. Reglas de ritmo, zonas de aviso y pruebas automáticas

### Una acción por unidad y turno (WEGO) y límite de lanzamientos

- **Planificación**: `planTurnCommand` mantiene una única orden por unidad y turno. Cualquier orden nueva (mover, atacar, atacar-mover, habilidad, parar/mantener) sustituye por completo las órdenes anteriores de esas unidades; no se pueden preparar dos habilidades ni movimiento + habilidad para la misma unidad. `clampTurnOrders` normaliza las órdenes de la IA y de la red con la misma regla (una por unidad, movimiento recortado al rango del turno).
- **IA y jefes**: `AIController.planTurn` recoge las acciones candidatas de su heurística y elige una sola por unidad (poción si está por debajo del 48 % de vida, curación para sanadores, defensivas/ultimate para luchadores y, si no, la orden de ataque/movimiento); `BossAIController.planTurn` lanza como máximo una habilidad o una orden de ataque por turno. En tiempo real la IA y los jefes también lanzan como máximo una habilidad por tick de decisión.
- **Resolución**: `World.beginTurnResolution()` abre la ventana de 2,0 s y reinicia los lanzamientos por unidad; durante ella `castAbility` rechaza un segundo lanzamiento no gratuito de la misma unidad (`turnCasts >= 1`) y el Mundo registra el consumo. `World.endTurnResolution()` cierra la ventana al terminar los 40 ticks (también en `TurnLockstepSession` online, que normaliza las órdenes de ambos jugadores con `clampTurnOrders`).
- **Bloqueo por tick (todos los ritmos)**: una unidad no puede lanzar dos habilidades no gratuitas en el mismo tick de 0,05 s (`lastCastTick`); los lanzamientos instantáneos encadenados deben esperar al siguiente tick. Los autoataques y efectos automáticos (DoT, poderes pasivos, auto-lanzamiento de combos) no cuentan como «acción» ordenada.
- Aproximación: es una regla del simulador solicitada para hacer el modo táctico más legible, no una restricción del cliente de Albion (donde una unidad puede activar varias instantáneas en el mismo instante si su build lo permite).

### Zonas de aviso (telegráfico)

- `WorldSetup.telegraph = { teams, minDelay }` configura qué equipos marcan zonas antes de resolver sus habilidades de área (por defecto `minDelay = 1,0 s`). En las batallas locales contra IA/jefes se marca el equipo Rojo (IA/jefe); en PvP online se marcan ambos bandos; los replays conservan la configuración en `initialSetup.telegraph` / `ReplaySetup.telegraph`.
- En `beginSpell`, si el lanzador pertenece a un equipo telegrafiado y el hechizo es dañino/de control (se comprueba recursivamente `directattributechange`, `attributechangeovertime`, CC, `transformation` con `cceffect`, `spelleffectarea` y `applyspell`), no es de canalización/dash/arrastre/teletransporte/proyectil/enlace/combo/transformación y tiene una geometría de área utilizable (círculo de 2–16 m, cono de hasta 36 m, línea de hasta 40 m y 0,5–8 m de ancho, o `effectarearadius` raíz de 2–12 m), se crea una `TelegraphZone` con centro/origen, radio/apertura/longitud y momento de impacto `max(minDelay, hitdelay + 0,1)`.
- El efecto no se ejecuta al lanzar: queda en cola (`telegraphQueue`, ordenada por `impactAt`) y al llegar el impacto (`executeTelegraph`) se recalculan los objetivos con las posiciones actuales (círculos con `circleTargets` sobre el centro fijado; conos/líneas con `shapeTargets` desde la posición del lanzador y la dirección de lanzamiento) y se ejecutan las áreas y efectos raíz. Las unidades que salieron de la zona no reciben nada; las que siguen dentro sí. Si el lanzador muere antes del impacto, la zona se desvanece. Si el hechizo tenía tiempo de lanzamiento, el aviso se registra al completarse el casteo (antes ya se ve el aro de lanzamiento en el lanzador).
- Visualización (`BattleCanvas.drawTelegraph`): círculo/cono/línea translúcido con borde discontinuo animado, relleno y aro interior de cuenta atrás que avanzan con el tiempo, y etiqueta con el nombre de la habilidad. Color azul para equipo 0 y rojo para equipo 1.
- Aproximaciones: la geometría del aviso usa la primera área numérica de `spelleffectarea` (la misma que usa `scheduleSea`), por lo que áreas compuestas con radios dinámicos (p. ej. algunas variantes de Artillería infernal) o áreas circulares de más de 16 m no se telegrafían; los conos/líneas se aproximan a un sector/rectángulo fijo en la dirección de lanzamiento; las zonas auto-centradas usan la posición del lanzador en el impacto.

### Tipos de objetivo: suelo (área) vs objetivo de unidad

- `targetKind` clasifica cada hechizo según `@target` del cliente: `ground` → **suelo**; `enemy*` → **enemigo**; `friend*` → **aliado**; `self`/`caster` → **propia**; `allunmounted`, `all`, `allplayers`, `other` → **cualquier unidad** (Enlace de almas, Atadura móvil, Marca de sacrificio, Intercambio, Carga de escudo, Sombra interior, Imitar, Defensa dinámica, Prisión glacial, Explosión de llamas; los datos y descripciones permiten apuntar a enemigo, aliado o uno mismo); `knockeddownfriendplayer` → **aliado derribado** (Resurrección). Las pasivas sin `@target` no se lanzan.
- `targetingInfo(sp)` añade a cada hechizo su forma de entrega (`ground`/`unit`/`self`), radio de área, primera forma de área (`circle`/`cone`/`line` y `position`), tipo de ejecución (instantánea, casteo, canalización o casteo+canalización), pulsos e intervalo de canalización y si se interrumpe al moverse. Se usa en la barra de habilidades (etiquetas `SUELO`, `ENEM.`, `ALIADO`, `PROPIA`, `CUALQ.`, `DERRIB.`), tooltips, aviso de apuntado, vista previa del editor y pruebas.
- En el motor, las de suelo exigen `targetPos` y `autoTarget` las recorta al alcance/objetivo; las de objetivo usan `targetUnitId` (autoTarget elige una unidad para IA o cae al enemigo más cercano). Para objetivos `other`, `resolveTargets` devuelve la unidad elegida sea aliada o enemiga. Las de `any` aceptan cualquier unidad viva (con `dashDestination`/`channelArea`/trazador tratándolas como objetivo de unidad).
- Vista previa de apuntado (`BattleCanvas.drawAimPreview`): las de suelo muestran el aro de alcance y el área real (círculo en el punto, sector para conos, rectángulo para líneas); las de objetivo muestran el aro de alcance, resaltan la unidad válida bajo el cursor (aro + esquinas, gris fuera de alcance), trazan una línea al objetivo y dibujan el radio de área alrededor del objetivo si existe; sin objetivo válido muestran una marca gris tenue y el clic en el suelo no lanza nada.

### Casteo, canalización e interrupción por movimiento

- **Instantánea**: `@castingtime` = 0 y sin `channelingspell`; el efecto se aplica al aceptar el lanzamiento.
- **Casteo**: `@castingtime > 0`; `castAbility` guarda `unit.casting` con `remaining = castingtime × (1 − reducción)` y barra amarilla; al agotarse llama a `beginSpell`. Si el hechizo tiene además `channelingspell`, `beginSpell` inicia la canalización al terminar el casteo.
- **Canalización**: `startChannel` guarda `casting.channel` con `remainingTicks = effectcount`, `interval = effectinterval`, `timer = initialeffectinterval`, barra azul segmentada por pulso y `tickIndex`; cada tick ejecuta `fireChannelTick` con `executeNodeEffects` y `channelArea` (la duración total es `initial + interval × count + 0,25 s`). El inspector y la tarjeta hover muestran «Canalizando · N pulsos».
- **Interrupción por movimiento**: `orderMove`, `orderAttack`, `orderAttackMove`, `stopUnit` llaman a `interruptCasting(unit, motivo)` si `unit.casting` existe (loguea el motivo, muestra destello y limpia `casting`). Además `CastingState.startPos` guarda la posición al iniciar y `updateCasting` interrumpe si `dist(unit.pos, startPos) > 0,08` (cubre empujes, tirones, arrastres y teletransportes). `separateUnits` no desplaza a unidades que están casteando/canalizando para evitar interrupciones falsas por roces. Aturdimiento y silencio también interrumpen (`interruptCasting`); `interruptcast` de hechizos enemigos usa el mismo método. La interrupción es igual para casteo y canalización, por requisito de diseño; algún hechizo del cliente con `@allowmovement` (p. ej. Marca de sacrificio) se simplifica a esta regla general.
- `AIController`/`BossAIController` no emiten órdenes para unidades que están casteando/canalizando, por lo que no cancelan sus propias canalizaciones (relevante en turnos, donde un casteo/canalización puede cruzar de un turno al siguiente).

### Tiempos de habilidad: enfriamiento, casteo y canalización

- **Enfriamiento**: `baseCooldown(sp)` devuelve el `@recastdelay` numérico del cliente **incluido 0** (Flecha ígnea, Fragmento de hielo, Proyectil inestable, Imitar, Golpe desgarrador, Escudo sagrado…). Antes se inventaba un enfriamiento de 12 s cuando era 0; corregido. Solo si el campo falta se usa `multispell.timeoutcooldown` y, si tampoco existe, 0. El enfriamiento enemigo de jefes usa `cooldownOverride` de la ficha curada.
- En `castAbility` el enfriamiento se fija al activar la habilidad (inicio del casteo/canalización) con `effectiveCooldown(base, getCooldownRate(unit))` donde `effectiveCooldown = base / (1 + c/(1−c)) = base × (1 − c)` y `c` es la CDR efectiva (stats + buffs, tope 0,999). El contador baja `dt` cada tick aunque la unidad esté casteando o canalizando; en turnos solo baja durante la resolución. Para `multispell`, durante la ventana la habilidad no está bloqueada por CD; si se encadena se aplica el enfriamiento del seguimiento (su propio `@recastdelay`) y si la ventana caduca se aplica `@timeoutcooldown` sin el antiguo mínimo artificial de 8 s. Los seguimientos repetibles (`castableonlyonce: false`) usan `max(0,5 s, recastdelay)` como intervalo.
- **Casteo**: `castTimeOf(sp) × (1 − getCastReduction(unit))` con reducción acotada a [0; 0,9]; `CastingState.remaining/total` se descuentan `dt` por tick y la barra amarilla refleja el progreso. El efecto se ejecuta al completar exactamente el último tick (0,4 s = 8 ticks; 0,3 s = 6 ticks con 25 % de reducción).
- **Canalización**: `channelTiming(sp)` lee `channelingspell` (`effectcount`, `effectinterval`, `initialeffectinterval`, `hitdelay`) y calcula `duration = initial + interval × (ticks − 1)`, fórmula del cliente contrastada con All Things Albion (Rayo de hielo 2,7 s, Lluvia de flechas 1,5 s, Artillería de fuego 3,0 s, Temblor sísmico 1,6 s, El vacío 4,0 s, Descarga ártica 2,2 s, Rayo fortalecedor 4,75 s, Rayo sagrado 3,0 s, Muro de viento 6,0 s, Disparo automático 1,5 s, Cien puñetazos 2,5 s). Antes se usaba `initial + interval × count + 0,25 s`, demasiado largo y con un pulso perdido por el desfase de un tick.
- `startChannel` fija `casting.remaining = total = duration`, `channel.startedAt = time`, `channel.initial`, `channel.tickIndex = 0`; si `initial ≤ 0` ejecuta el primer pulso de inmediato. `updateCasting` dispara los pulsos cuando `time ≥ startedAt + initial + tickIndex × interval` (instantes absolutos, sin deriva por acumulación de intervalos) y termina la canalización cuando se agotan los pulsos o `remaining ≤ 1e-6`. El barra azul de la UI tiene una marca por pulso y muestra pulsos y segundos restantes.
- **Pulsos condicionales**: `evalCondValue` soporta `IfChannelTick` (1-based) con `equals`/`greaterOrEqual`/etc. y `modulo` (Temblor sísmico pulsa en 1, 3 y 7; Descarga ártica alterna áreas por paridad; VFX de Rayo de hielo en pulsos impares). También se añadió `IfTargetType` (`player`/`mob`) para efectos como Cien puñetazos o inmunidades de Muro de viento.
- **Áreas de canalización**: los `spelleffectarea` del nodo de canal con `linktochanneling` (Muro de viento, El vacío, Cien puñetazos) se ejecutan una sola vez al iniciar la canalización mediante `scheduleSea`; sus nodos internos (`pulsingspell`, buffos) gestionan la repetición (Cien puñazos: 10 pulsos cada 0,25 s). Antes se omitían por `skipDelivery` o se habrían multiplicado por pulso.
- **Retardo de impacto de canal**: si el nodo de canal define `hitdelay` (Lluvia de flechas 0,5 s), cada pulso programa su efecto con `this.after(hitDelay, …)` usando una instantánea del estado de canal, de modo que los impactos ocurren 0,5 s después de cada lanzamiento aunque la canalización ya haya terminado. Los pulsos ya lanzados siguen su cuenta atrás si la canalización se interrumpe.
- **Tiempo total casteo + canalización**: si el hechizo raíz tiene `@castingtime > 0` y `channelingspell` (Artillería de fuego 1,5 + 3,0 s; Cien puñetazos 0,5 + 2,5 s; Motor divino 0,7 + 2,6 s), primero se completa el casteo y luego empieza la canalización; el enfriamiento corre desde la activación inicial.
- `areaShape` interpreta también radios/anchuras dinámicos del cliente (`"2-8.5"`, `"AS0:0;2.0:4;…"`) tomando el valor máximo; mejora la geometría de áreas de canal y de las zonas de aviso.
- Limitaciones: se ignoran `@standtime`, `@hitdelay` del hechizo raíz más allá de su uso existente, el `energyusage` por pulso de algunas canalizaciones y los `@endeffect` de canal; los `@allowmovement` del cliente se sustituyen por la regla general de interrupción al moverse.

### Pruebas automáticas y balance

- `src/engine/balance.ts` ejecuta batallas IA vs IA (PvP por plantillas, jefes PvE y rondas WEGO) y valida resultado, finitud, salud/posiciones, duración máxima, una acción por unidad en turnos, ausencia de daño, etc. `scripts/balance.mjs` es el programa de consola (`npm run sim`, `sim:quick`, `sim:check`, `sim:full`) y `BalanceModal` la interfaz in-app; el detalle está en `docs/BALANCE.md`.
- El comparador A/B (`compareTeams`) sigue siendo una herramienta puntual para dos equipos; la batería de balance usa las plantillas oficiales y los 8 jefes con escalado real del simulador. Los resultados sirven para detectar regresiones y desequilibrios relativos, no son una predicción del balance del juego real.

## 6. Determinismo, replays y QoL

- `World` es determinista: misma semilla, configuración y secuencia de órdenes producen el mismo resultado. Los efectos visuales no consumen el RNG de combate.
- Cada `World` registra su configuración inicial (`initialSetup`: modo, mapa, semilla, duración, equipos y jefes) y todas las órdenes aplicadas con su tick (`recordedCommands`, incluidas las de IA y las de jugador). Un replay crea un `World` nuevo y reaplica las órdenes grabadas en su tick exacto antes de cada paso, reproduciendo la partida (verificado en `tests/qol.test.ts`).
- El comparador A/B ejecuta partidas IA vs IA con semillas deterministas (`baseSeed + i·7919`), sin mutar los equipos.
- Las bibliotecas de equipos/builds/replays usan `localStorage` y revalidan contra el dataset T7 al cargar. Los JSON importados se validan (modo, equipos, hechizos, mapa, semilla).
- La IA es una heurística propia (enfoque al sanador, uso de E en cúmulos, curación al aliado más débil, kiteo de rangos, combos); no pretende imitar a jugadores expertos.

## 7. Diferencias conocidas frente al cliente

1. No hay monturas de batalla, recolección, islas, capas de facción sin efecto de combate, pérdida de objetos, durabilidad, fama ni plata.
2. El cálculo de resiliencia usa el tipo del arma para decidir melee/ranged y cuenta atacantes distintos; no reproduce la mezcla exacta de atacantes melee/ranged/mounted.
3. Los límites de buffs activos de `ActiveBuffScaling` se importan al dataset, pero solo se aplican de forma parcial (topes de bonus y defensa); no todas las categorías tienen tope dinámico.
4. «Una sola copia del último efecto» en buffs de grupo no se implementa de forma general: los buffs del mismo hechizo se refrescan y los de hechizos distintos se acumulan.
4-bis. Por requisito de diseño del simulador, una unidad solo puede preparar una acción por turno WEGO, lanzar una habilidad por ventana de turno y nunca dos habilidades no gratuitas en el mismo tick; las zonas de aviso retrasan las áreas enemigas y solo afectan a quien siga dentro al impactar.
5. Las ventanas de combo y los auto-lanzamientos son aproximaciones del comportamiento del cliente (ventana `@timewindow`, enfriamiento de castigo, intervalo mínimo de 0,5 s en seguimientos repetibles con `recastdelay` 0).
6. Los jefes PvE son encuentros adaptados (subconjunto de habilidades, escalado de HP/daño por tamaño de equipo, IA por rango y enfriamiento, fases por umbral de salud 70 %/35 % y sin invocaciones de esbirros ni condiciones internas del cliente).
7. Los modos de objetivo (Captura de puntos y Reliquia) y los dos mapas nuevos son reglas del simulador inspiradas en los objetivos ZvZ de Albion: no reproducen marcadores de facción, niebla de guerra ni variantes climáticas del cliente. La línea de tiempo, el heatmap y el comparador estadístico son herramientas de análisis propias y no alteran la simulación determinista.
8. El autopiloto táctico (perfiles por rol, perfiles personalizados y reglas avanzadas) y la IA clásica son automatizaciones propias del simulador para jugar y simular batallas; no replican la IA interna del cliente. Sus decisiones usan solo información visible del mundo, son deterministas y se registran como comandos normales compatibles con replays, turnos y PvP online.
6-bis. Los tipos de objetivo y la interrupción de casteos/canalizaciones al moverse se aplican de forma uniforme; habilidades de cliente con `@allowmovement` o proyectiles de trayectoria (skillshots con área desplazada) se aproximan con la regla general y el área en el punto de lanzamiento.
6-ter. El enfriamiento se mide desde la activación de la habilidad (no desde el fin del casteo/canalización); el enfriamiento del cliente no indica explícitamente el instante de inicio y se documenta esta convención. Los `@endeffect` de canalización y el coste de energía por pulso no se ejecutan.
7. Las formas de cambiaformas usan los valores `*scaled` de `transformations.json` sin reescalar por IP y no reproducen el modelo/animaciones del cliente.
8. La regeneración de salud/energía y la healing sickness son aproximaciones de las reglas del cliente.
