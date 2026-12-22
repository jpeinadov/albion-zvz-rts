# Publicación, Git y releases

Esta guía cubre el flujo completo para versionar el proyecto, publicarlo en GitHub y distribuir la primera release para **Windows**, **Linux** y **macOS**.

## 1. Estado del repositorio

El repositorio está inicializado en local con la rama `main`, el commit inicial y los tags `v0.1.0` (primera release), `v0.2.0` (gráficos/cámara/resumen), `v0.3.0` (Sprint A), `v0.4.0` (Sprint B), `v0.5.0` (Sprint C), `v0.5.1` (corrección de plantillas en la sala), `v0.6.0` (Sprint D: autopiloto táctico) y `v0.6.1` (actualización de documentación y ejemplos), `v0.7.0` (Sprint E: escuadrones/anclas/kiteo por cooldowns y batalla de ejemplo 20v20), `v0.7.1` (HUD de vida de escuadrones azul/rojo y repliegue de kiteo más corto), `v0.8.0` (auditoría completa de habilidades y fidelidad del intérprete) y `v0.9.0` (release actual: batallas de ejemplo contra jefes y auditoría de equilibrio de jefes):

```bash
git status
git log --oneline --decorate
git tag -n
```

Configuración aplicada:

- `.gitignore` excluye `node_modules/`, `dist/`, `release/`, `data/raw/` (~140 MB de crudos descargables), cobertura, logs, variables de entorno, temporales y ficheros de sistema/editor.
- `.gitattributes` normaliza finales de línea (`LF` para scripts Unix, `CRLF` para `.cmd`/`.bat`, binarios para imágenes/fuentes).
- Se versionan: código (`src/`, `server/`), pruebas (`tests/`), scripts (`scripts/`), documentación (`docs/`, `README.md`, `CHANGELOG.md`), configuración (`package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`), dataset compilado (`data/generated/albion.json` y `build-report.json`), lock de datos (`data/lock.json`), retratos de jefes (`public/bosses/`) y workflows (`.github/workflows/`).

## 2. Publicar en GitHub

Requisitos: `git` y, opcionalmente, [GitHub CLI](https://cli.github.com/) (`gh auth login`).

### Crear el repositorio y subir el código

Con GitHub CLI (sustituye el nombre si quieres otro):

```bash
# Repositorio privado:
gh repo create albion-zvz-rts --private --source=. --remote=origin --push

# O público:
gh repo create albion-zvz-rts --public --source=. --remote=origin --push

# Subir también el tag de la release actual:
git push origin v0.9.0
```

También se puede hacer desde la web de GitHub: crea un repositorio vacío (sin README ni licencia) y después:

```bash
git remote add origin git@github.com:<usuario>/albion-zvz-rts.git
git push -u origin main
git push origin v0.9.0
```

> Si al crear el repositorio desde la web marcas «Add a README» o licencia, tendrás que integrar esos commits antes de hacer push (`git pull --rebase origin main`).

### Qué ocurre al subir el tag

El workflow [`release.yml`](../.github/workflows/release.yml) se dispara con cualquier tag `v*`:

1. Ejecuta en matriz `ubuntu-latest`, `windows-latest` la validación completa (`npm ci`, `npm run validate` y `npm run sim:check`); los dos targets de macOS se empaquetan de forma cruzada en `ubuntu-latest`.
2. Empaqueta cada target con `node scripts/package-release.mjs --target <target>`.
3. La job `publish` descarga todos los paquetes, genera `SHA256SUMS.txt` y publica una **GitHub Release** con notas automáticas y todos los artefactos adjuntos.

El token `GITHUB_TOKEN` que proporciona Actions es suficiente; el workflow declara `permissions: contents: write` solo en la job de publicación. No hace falta configurar ningún secreto.

## 3. CI y releases en GitHub Actions

| Workflow | Cuándo se ejecuta | Qué hace |
| --- | --- | --- |
| `.github/workflows/ci.yml` | Push a `main` y pull requests | `npm ci`, `npm run validate` (dataset + TypeScript + 160 tests + build) y `npm run sim:check` (21 batallas, 0 errores/avisos); sube `dist/` como artefacto temporal |
| `.github/workflows/release.yml` | Push de tags `v*` o lanzamiento manual (`workflow_dispatch`) | Matriz de empaquetado por sistema/arquitectura + publicación de GitHub Release con checksums |
| `.github/workflows/pages.yml` | Push a `main` o lanzamiento manual (`workflow_dispatch`) | Validación + tests, build estático (`VITE_BASE=./`, `VITE_STATIC_DEMO=1`) y despliegue en GitHub Pages (demo sin PvP online) |

Targets de la matriz de release:

| Target | Runner | Paquete generado |
| --- | --- | --- |
| `linux-x64` | `ubuntu-latest` | `albion-zvz-rts-<versión>-linux-x64.tar.gz` |
| `windows-x64` | `windows-latest` | `albion-zvz-rts-<versión>-windows-x64.zip` |
| `macos-arm64` | `ubuntu-latest` | `albion-zvz-rts-<versión>-macos-arm64.zip` |
| `macos-x64` | `ubuntu-latest` | `albion-zvz-rts-<versión>-macos-x64.zip` |

Los paquetes de macOS se empaquetan de forma cruzada en `ubuntu-latest`: el script descarga el runtime oficial `darwin-arm64` o `darwin-x64`, lo incrusta con permisos de ejecución y crea el `.zip` con `zip` (en los runners de macOS se usa `ditto`). Así se evita depender de la cola de runners macOS de GitHub Actions, que puede retrasar o cancelar la publicación. El script admite además `windows-arm64` y `linux-arm64` si se añaden a la matriz.

### Lanzar una nueva versión

1. Actualiza la versión en `package.json` (versionado semántico) y documenta los cambios en `CHANGELOG.md`.
2. Ejecuta en local `npm run validate && npm run sim:check`.
3. Confirma y etiqueta:

   ```bash
   git add package.json package-lock.json CHANGELOG.md
   git commit -m "chore(release): v0.5.0"
   git tag -a v0.5.0 -m "Albion ZvZ RTS v0.5.0"
   git push origin main --follow-tags
   ```

4. Comprueba la pestaña **Actions** y, cuando termine, la release en **Releases** del repositorio.

## 4. Empaquetado local

El empaquetado usa [`scripts/package-release.mjs`](../scripts/package-release.mjs). Descarga (y cachea en el directorio temporal del sistema) el runtime oficial de Node.js de `nodejs.org` para el target, copia el servidor, la interfaz compilada, el dataset, `node_modules/ws`, la documentación y crea un lanzador nativo.

```bash
# Target del sistema anfitrión (macOS arm64 en este equipo):
npm run release:local

# Todos los targets publicados (linux-x64, windows-x64, macos-arm64, macos-x64):
npm run release:all

# Un target concreto o tras haber compilado ya:
npm run build
node scripts/package-release.mjs --target windows-x64
node scripts/package-release.mjs --target linux-x64
node scripts/package-release.mjs --target macos-arm64
node scripts/package-release.mjs --target macos-x64
# Targets adicionales soportados bajo demanda:
node scripts/package-release.mjs --target windows-arm64
node scripts/package-release.mjs --target linux-arm64
```

Variables opcionales:

| Variable | Por defecto | Uso |
| --- | --- | --- |
| `RELEASE_VERSION` | `version` de `package.json` | Nombre de los artefactos (`albion-zvz-rts-<versión>-<os>-<arch>`) |
| `NODE_RUNTIME_VERSION` | `22.14.0` | Versión de Node.js a incrustar (LTS) |

Los artefactos quedan en `release/` (ignorado por git). El script imprime el tamaño de cada archivo y se puede pasar `--keep-stage` para conservar la carpeta desempaquetada y probarla.

### Contenido de cada paquete

```
albion-zvz-rts-<versión>-<os>-<arch>/
  Iniciar.cmd              (Windows)
  Iniciar.command          (macOS, ejecutable)
  iniciar.sh               (Linux, ejecutable)
  LEEME.txt                instrucciones de inicio, puerto y aviso legal
  manifest.json            versión, target, runtime Node y commit
  README.md, CHANGELOG.md, docs/
  dist/                    interfaz web compilada (incluye bosses/)
  server/index.mjs         servidor estático + relay WebSocket
  node_modules/ws/         única dependencia de ejecución del relay
  data/generated/albion.json, build-report.json, data/lock.json
  node/node (o node.exe)   runtime oficial de Node.js v22.14.0
  node/LICENSE             licencia del runtime
```

El usuario final **no necesita instalar Node.js ni ejecutar `npm install`**: descomprime, ejecuta el lanzador y se abre `http://127.0.0.1:8877` (el servidor también intenta abrir el navegador automáticamente con `--open`).

- **Windows**: doble clic en `Iniciar.cmd`. Si SmartScreen avisa por ser un ejecutable/archivo descargado sin firma, pulsa «Más información → Ejecutar de todas formas».
- **macOS**: doble clic en `Iniciar.command`. Si Gatekeeper lo bloquea por estar descargado de Internet, clic derecho → «Abrir», o en Terminal `xattr -dr com.apple.quarantine <carpeta>` / `chmod +x Iniciar.command`.
- **Linux**: `chmod +x iniciar.sh && ./iniciar.sh` (necesita `xdg-open` para abrir el navegador; si no está, abre la URL manualmente).
- **Puerto**: por defecto `8877`; se puede cambiar con la variable de entorno `PORT` (`set PORT=9000` en Windows, `PORT=9000 ./iniciar.sh` en Unix).
- **Comprobación local del paquete macOS**: descomprimir el zip, ejecutar `node/node server/index.mjs --serve` dentro de la carpeta y abrir `http://127.0.0.1:8877`; debe cargar la portada, los retratos de `/bosses/` y funcionar el PvP online entre dos pestañas.

### Sumas de verificación

El workflow de release genera `SHA256SUMS.txt` junto a los paquetes. Para verificarlo tras descargar una release:

```bash
sha256sum -c SHA256SUMS.txt          # Linux
shasum -a 256 -c SHA256SUMS.txt      # macOS
certutil -hashfile <archivo> SHA256   # Windows (PowerShell: Get-FileHash <archivo> -Algorithm SHA256)
```

## 5. Publicación online: GitHub Releases, Pages y servidor web

- **Demo estática en GitHub Pages (publicada)**: https://jpeinadov.github.io/albion-zvz-rts/ . El workflow [`pages.yml`](../.github/workflows/pages.yml) se ejecuta en cada push a `main` (y manualmente con `workflow_dispatch`), valida datos/tipos/tests y la batería de balance, compila con `VITE_BASE=./` y `VITE_STATIC_DEMO=1`, y despliega `dist/` mediante `actions/upload-pages-artifact` + `actions/deploy-pages`.
  - **Qué incluye**: todos los modos locales —batallas vs IA 5v5/10v10/20v20, encuentros contra los 8 jefes, tutorial guiado, editor de builds, biblioteca de equipos/builds, comparador A/B, replays, pruebas automáticas de balance, manual, efectos y unidades procedurales, cámara 2.5D con desplazamiento libre, zoom 45 %–350 %, flechas, doble clic y minimapa, panel lateral con pestañas Resumen/Unidades/Registro (filtros, orden, DPS/HPS/DTPS, overheal y escudos absorbidos), códigos de build `AZR1.`, biblioteca de 266 builds comunitarias de Albion Builds · Muspelmheim adaptadas a T7.0, pathfinding y formación, cola de órdenes con Mayús, posturas/prioridades de objetivo, audio procedural, línea de tiempo con mapa de calor y exportación PNG/CSV/JSON, comparador A/B estadístico, cinco mapas con modos de Captura de puntos y Reliquia, jefes con fases y autopiloto táctico programable por unidad (perfiles integrados y personalizados con reglas avanzadas, intervención Auto/Manual, local/turnos/online/replays).
  - **Qué no incluye**: el relay WebSocket del PvP online. En la demo estática, el botón «Duelo PvP online» abre un aviso explicativo con enlace a las releases en lugar de intentar conectarse a un servidor inexistente.
  - **Detalles técnicos**: `vite.config.ts` usa `base: process.env.VITE_BASE || '/'`; en Pages se compila con `VITE_BASE=./`, de modo que los assets y `dist/bosses/*` se resuelven relativos a la subruta `/albion-zvz-rts/` (el helper `src/ui/assetUrl.ts` resuelve las rutas públicas de `/bosses/`). `VITE_STATIC_DEMO=1` activa la bandera `IS_STATIC_DEMO` (`src/config.ts`), que muestra el aviso de PvP online y el pill «Demo estática · sin PvP online» en la portada. En el servidor local y en los paquetes portables esos flags no se activan y todo funciona igual que antes.
  - **Requisito de visibilidad**: en el plan gratuito de GitHub, Pages solo está disponible para repositorios públicos (en privado la API responde 422 «Your current plan does not support GitHub Pages for this repository»). El repositorio se hizo público para habilitar la demo. Si vuelve a ser privado, hay que desactivar/eliminar el workflow de Pages o cambiar a un plan que lo permita.
  - **Habilitar Pages** (si se recrea el repo): en Settings → Pages elige Source = **GitHub Actions**, o vía API:
    ```bash
    gh api -X POST repos/<usuario>/albion-zvz-rts/pages -f build_type=workflow
    ```
  - **Probar la build estática en local** antes de publicar:
    ```bash
    VITE_BASE=./ VITE_STATIC_DEMO=1 npm run build
    # Sirve dist/ bajo una subruta, p. ej. /albion-zvz-rts/, con python3 -m http.server
    # y abre http://127.0.0.1:8000/albion-zvz-rts/
    ```
  - **Variante con relay externo** (opcional, para un hosting estático con PvP online): compila sin `VITE_STATIC_DEMO` y define `VITE_WS_URL=wss://tu-servidor/ws` apuntando a un relay Node desplegado aparte. La demo actual de Pages prioriza ser 100 % estática y autónoma, por lo que oculta el PvP online.
- **GitHub Releases (recomendado para jugar con PvP online local)**: los paquetes portables de Windows/Linux/macOS incluyen interfaz, servidor y relay WebSocket, y quedan disponibles para descarga directa en la página de Releases del repositorio sin que el usuario necesite Node instalado.
- **Servidor web propio para PvP online**: el mismo `npm start` sirve la interfaz y el relay en un único puerto (`PORT` configurable, por defecto 8877). Se puede desplegar en cualquier proveedor que ejecute Node y WebSockets (Render, Railway, Fly.io, VPS, etc.) con:
  - Build: `npm ci && npm run build`
  - Start: `npm start`
  - Variable opcional: `PORT` (muchos proveedores la asignan automáticamente).
- **Limitación importante de GitHub**: GitHub *no* ejecuta servidores WebSocket persistentes en Pages ni en Releases; las Releases solo alojan los archivos descargables y Pages solo sirve ficheros estáticos. Para jugar online desde el navegador a través de Internet hace falta desplegar el servidor Node en un hosting aparte, usar un relay externo (`VITE_WS_URL`), o que los jugadores usen el paquete local (el anfitrión ejecuta su servidor y comparte la URL/IP si está en la misma red).

## 6. Comprobaciones antes de publicar

```bash
npm ci
npm run validate        # data:check + typecheck + 160 tests + build
npm run sim:check       # 21 batallas, 0 errores, 0 avisos
npm run release:local   # empaqueta el target anfitrión en release/
# Opcionales, requieren Chrome real y servidor de producción en :8877:
npm start &
npm run e2e:local && npm run e2e:online && npm run e2e:turns && npm run e2e:features
```

En macOS se puede ajustar el navegador con `CHROME_PATH`; en Linux/CI usar `CHROME_PATH=/usr/bin/google-chrome` (o el binario de Chromium disponible). Las pruebas E2E no se ejecutan en los workflows por defecto para evitar depender de Chrome y de la API externa de iconos; se ejecutan en local antes de etiquetar una release.
