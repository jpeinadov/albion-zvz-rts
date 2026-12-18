/**
 * Resuelve una ruta de un recurso público (`public/…`) respecto a la base de
 * Vite (`import.meta.env.BASE_URL`). En el servidor local la base es `/` y en
 * la demo de GitHub Pages es `./`, de modo que `/bosses/…` pasa a ser relativo
 * a la subruta del proyecto (`/albion-zvz-rts/bosses/…`).
 */
export function assetUrl(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return base + path.replace(/^\/+/, '');
}
