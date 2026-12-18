import { useState } from 'react';
import { iconUrl, itemName, spellIconCandidates, spellName } from '../data';

// Caché de URLs resueltas/fallidas para no repetir peticiones 404 en cada render.
const resolvedSpellIcons = new Map<string, string>();
const deadIconUrls = new Set<string>();

function initials(text: string): string {
  const words = text.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function ItemIcon({ id, size = 44, className = '' }: { id: string | null | undefined; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const label = id ? itemName(id) : 'Vacío';
  if (!id || failed) {
    return (
      <span className={'icon-fallback ' + className} style={{ width: size, height: size, fontSize: Math.max(10, size * 0.3) }} title={label}>
        {id ? initials(label) : '—'}
      </span>
    );
  }
  return (
    <img
      className={'item-icon ' + className}
      src={iconUrl(id, Math.max(48, Math.min(128, size * 2)))}
      alt={label}
      title={label}
      width={size}
      height={size}
      draggable={false}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function SpellIcon({ spellId, uisprite, size = 36, className = '', itemId }: { spellId: string; uisprite?: string; size?: number; className?: string; itemId?: string | null }) {
  // El tamaño de petición se normaliza para reutilizar la caché entre tamaños parecidos.
  const requestSize = Math.max(48, Math.min(128, Math.round(size * 2 / 16) * 16));
  const cacheKey = spellId + '|' + (uisprite ?? '') + '|' + requestSize + '|' + (itemId ?? '');
  const label = spellName(spellId);
  const all = spellIconCandidates(spellId, uisprite, requestSize, itemId);
  const cached = resolvedSpellIcons.get(cacheKey);
  const ordered = cached && !deadIconUrls.has(cached) ? [cached, ...all.filter((u) => u !== cached)] : all;
  const [fail, setFail] = useState<{ key: string; urls: string[] }>({ key: cacheKey, urls: [] });
  const failed = fail.key === cacheKey ? fail.urls : [];
  const url = ordered.find((u) => !deadIconUrls.has(u) && !failed.includes(u));
  if (!url) {
    return (
      <span className={'spell-fallback ' + className} style={{ width: size, height: size, fontSize: Math.max(9, size * 0.3) }} title={label}>
        {initials(label)}
      </span>
    );
  }
  return (
    <img
      className={'spell-icon ' + className}
      src={url}
      alt={label}
      title={label}
      width={size}
      height={size}
      draggable={false}
      loading="lazy"
      onLoad={() => { if (url !== cached) resolvedSpellIcons.set(cacheKey, url); }}
      onError={() => {
        deadIconUrls.add(url);
        if (cached === url) resolvedSpellIcons.delete(cacheKey);
        setFail({ key: cacheKey, urls: [...failed, url] });
      }}
    />
  );
}

export function SupportBadge({ level, compact = false }: { level: string; compact?: boolean }) {
  const map: Record<string, [string, string]> = {
    full: ['Fiel', 'badge-full'],
    adapted: ['Adaptado', 'badge-adapted'],
    limited: ['Limitado', 'badge-limited'],
    unsupported: ['No soportado', 'badge-unsupported'],
  };
  const [label, cls] = map[level] ?? ['?', 'badge-adapted'];
  return <span className={'badge ' + cls} title={'Nivel de fidelidad frente al juego: ' + label}>{compact ? '●' : label}</span>;
}
