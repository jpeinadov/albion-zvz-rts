# Pipeline de datos

## 1. Sincronización (`scripts/sync-data.mjs`)

- Consulta `https://api.github.com/repos/ao-data/ao-bin-dumps/commits/master` y fija el SHA del commit.
- Descarga desde `raw.githubusercontent.com/<repo>/<sha>/`:
  - `items.json`
  - `spells.json`
  - `localization.json`
  - `gamedata.json`
  - `mobs.json`
  - `transformations.json`
- Guarda los ficheros en `data/raw/` y sus SHA-256 en `data/lock.json`, junto con la fecha y el mensaje del commit.
- Si el commit no cambia y los hashes locales coinciden, no vuelve a descargar (usar `--force` para forzar, `--offline` para usar solo `data/raw/`).
- Soporta `GITHUB_TOKEN` para evitar límites de la API.

## 2. Compilación (`scripts/build-data.mjs`)

1. Verifica que los SHA-256 de `data/raw/` coinciden con `data/lock.json` (salvo `--allow-stale`).
2. Carga localizaciones `EN-US` y `ES-ES`.
3. Selecciona objetos T7 utilizables:
   - armas de combate (`weapon`) y bastones de cambiaformas (`transformationweapon`) T7 con `slottype=mainhand` y `shopcategory=weapons` (excluye herramientas);
   - offhands, cabezas, petos, botas y capas de combate (excluye objetos de recolección y mochilas);
   - pociones T7 (excluye la poción de reinicio de mobs);
   - comidas T7 (`MEAL_*`).
4. Resuelve `craftingspelllist` de forma recursiva: sigue `@reference`, aplica `removespell` y añade `craftspell`. Así se obtienen las opciones Q (`slots=1`), W (`slots=2`), E (`slots=3`) y pasivas; en armaduras, las pasivas se separan por ranura (`1`/`2`).
5. Añade a las semillas los hechizos de los jefes curados (`BOSS_DEFS`, subconjunto de la IA de `mobs.json`) y los de las 8 formas de `transformations.json` (Q/W/E y pasivas de cada forma). Calcula el cierre de hechizos alcanzables recorriendo referencias (`spell`, `endeffect`, `effect`, etc.). El dataset actual contiene 1831 hechizos.
6. Normaliza el árbol XML: elimina prefijos `@`, quita nodos de VFX/audio/localización y conserva los campos mecánicos.
7. Asigna un nivel de soporte heurístico (`full`, `adapted`, `limited`, `unsupported`) a partir de las claves de mecánica presentes y guarda los nombres y descripciones oficiales EN/ES.
8. Compila jefes PvE: para cada entrada de `BOSS_DEFS` toma la ficha del mob (`hitpointsmax`, `abilitypower`, `attackdamage`, `attackspeed`, `attackrange`, `attacktype`, armadura, resistencias, CC, velocidad, regeneración, radio, energía), su nombre localizado ES/EN, retrato local (`public/bosses/<icon>`) y hasta 7 habilidades con enfriamiento y etiqueta ES. Compila las 8 transformaciones de `transformations.json` (estadísticas `*scaled`, listas de hechizos por ranura y pasivas).
9. Extrae de `gamedata.json`:
   - `PlayerFocusFire` (tabla de atacantes y ventana);
   - `CrowdControlDiminishingReturns` (factores y tiempos de decaimiento por tipo);
   - `PlayerHealingSickness` + valores de los buffs `HEALINGSICKNESS_n`;
   - `ActiveBuffScaling`;
   - umbrales de `AoeEscalation`.
10. Escribe:
   - `data/generated/albion.json` (dataset que consume la app);
   - `data/generated/build-report.json` (recuentos, avisos y elementos excluidos).

## 3. Comprobación (`scripts/check-data.mjs`)

`npm run data:check` valida:

- commit y hashes contra `data/lock.json`;
- que todos los objetos son T7 y que existen las categorías mínimas;
- que las armas (incluidos los 8 bastones de cambiaformas) tienen Q, E y 4 pasivas y que todas las referencias existen en el dataset;
- que hay 8 jefes T8 con al menos 4 habilidades, nombres ES, icono local en `public/bosses/` y hechizos existentes;
- que hay 8 transformaciones con estadísticas, Q/E y hechizos existentes, y que cada bastón referencia una transformación válida;
- que no hay IDs duplicados;
- que el cierre de hechizos supera los 1000 elementos y la cobertura fiel supera 500 (actualmente 1831 hechizos, 1562 fieles, 0 limitados);
- que no hay errores del compilador;
- si `data/raw/` está presente, que sus hashes coinciden con el lock.

Las referencias a ayudantes ausentes en `spells.json` (p. ej. `HOLYSHIELD_TARGET`) se registran como aviso: el intérprete las omite.

## 4. Uso en la aplicación

- `src/data/index.ts` importa el JSON generado y expone `dataset`, `items`, `spells`, `rules`.
- `scripts/build-data.mjs` es determinista salvo `generatedAt` y nombres de ficheros; el dataset se versiona para que la app arranque sin red.
- Para actualizar tras un parche del juego: `npm run data:update && npm run validate`.

## 5. Añadir objetos o tiers

El compilador está parametrizado por `const TIER = 7`. Para otros tiers habría que ampliar la selección y la UI; el motor ya escala por IP usando el `@itempower` de cada objeto.

## 6. Modelos 3D y arte del cliente (investigación)

Referencias locales encontradas en el cliente instalado de Albion Online (macOS):

- `~/Library/Application Support/Sandbox Interactive GmbH/Albion Online Launcher/game/Albion-Online.app/Contents/Resources/Data/`
  - `resources.assets` (~2,1 GB) y `resources.assets.resS` (~3,1 GB): recursos Unity (texturas, mallas, materiales) del cliente.
  - `StreamingAssets/CustomMeshes/meshes.toc` (~3954 entradas) y `meshpackage000.pmsh` … `meshpackage010.pmsh` (~314 MB): mallas de equipo del personaje.
    - 3692 entradas `CharacterBuilder/EQUIPMENT/…` con todas las armas, cascos, petos, botas, capas y objetos de Toolmaker por tier/set (p. ej. `T7_2H_DUALSWORD_01`, `T7_2H_KNUCKLES_*`).
    - 262 entradas `OnDemandMeshes/WithBones/…` y `OnDemandMeshes/WithoutBones/…` (puertas y estructuras).
    - Cada línea del `.toc` es `ruta:paquetepmsh:offset:longitud`. El contenido de los `.pmsh` es un formato propio empaquetado/cifrado; no se ha desarrollado extractor.
  - Los jefes y mobs no aparecen en `meshes.toc`; sus mallas/texturas estarían en los recursos Unity o se descargan bajo demanda.
- API oficial de render (`render.albiononline.com`): `/v1/item/{id}.png` y `/v1/spell/{uisprite}.png` funcionan y son los que usa la app; `/v1/mob/…`, `/v1/avatar/…` y `/v1/character.png` devuelven 404. Los retratos de jefes se sirven localmente desde `public/bosses/`.
- Para una vista 3D real con modelos del juego habría que extraer los recursos Unity (`resources.assets`) o descifrar los `.pmsh` con herramientas externas (AssetStudio/AssetRipper/UnityPy, con posible cifrado/IL2CPP), respetando la licencia de Sandbox Interactive. La vista 2.5D implementada en `src/ui/BattleCanvas.tsx` + `src/ui/camera.ts` no necesita esos modelos: usa las fichas/retratos actuales con proyección isométrica y volumen vectorial.
