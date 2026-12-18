/**
 * Banderas de compilación.
 * `VITE_STATIC_DEMO=1` se usa en la demo estática de GitHub Pages: la interfaz
 * y todos los modos locales funcionan, pero no hay relay WebSocket para PvP online.
 */
export const IS_STATIC_DEMO = String(import.meta.env.VITE_STATIC_DEMO ?? '') === '1';

export const GITHUB_REPO_URL = 'https://github.com/jpeinadov/albion-zvz-rts';
export const RELEASES_URL = GITHUB_REPO_URL + '/releases/latest';
