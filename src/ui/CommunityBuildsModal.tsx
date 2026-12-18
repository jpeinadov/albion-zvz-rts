import { useMemo, useState } from 'react';
import { BookMarked, ExternalLink, Search, X } from 'lucide-react';
import { itemName } from '../data';
import {
  communityBuilds, communityCategories, communityComps, communityContents, communitySource,
  filterCommunityBuilds, type CommunityFlatBuild,
} from '../data/community';
import type { Build } from '../engine/types';
import { ItemIcon } from './icons';

const PAGE_LIMIT = 80;

export function CommunityBuildsModal({ onLoad, onClose }: { onLoad: (build: Build, entry: CommunityFlatBuild) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [compId, setCompId] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('');
  const filtered = useMemo(
    () => filterCommunityBuilds(communityBuilds, { query, compId, content, category, weaponName: (id) => itemName(id) + ' ' + itemName(id, 'en') }),
    [query, compId, content, category],
  );
  const visible = filtered.slice(0, PAGE_LIMIT);
  const commitShort = communitySource.commit.slice(0, 10);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal library-modal community-modal">
        <header className="modal-header">
          <div>
            <h2><BookMarked size={19} /> Builds de la comunidad · Muspelmheim</h2>
            <p>Builds de <a className="inline-link" href={communitySource.page} target="_blank" rel="noreferrer">{communitySource.name} <ExternalLink size={11} /></a> adaptadas a T7.0 (<code>{communitySource.commit.slice(0, 10)}</code> · actualizado {communitySource.sourceUpdated ?? 's/f'}). Se revalidan al cargarlas en el editor.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="community-controls">
          <label className="community-search">
            <Search size={14} />
            <input
              autoFocus
              type="search"
              value={query}
              placeholder="Buscar por arma, rol, compos, contenido o habilidad adaptada…"
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Buscar builds comunitarias"
            />
          </label>
          <select value={compId} onChange={(e) => setCompId(e.target.value)} aria-label="Filtrar por composición">
            <option value="">Todas las compos ({communityComps.length})</option>
            {communityComps.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.buildCount})</option>)}
          </select>
          <select value={content} onChange={(e) => setContent(e.target.value)} aria-label="Filtrar por contenido">
            <option value="">Todo el contenido</option>
            {communityContents.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filtrar por rol">
            <option value="">Todos los roles</option>
            {communityCategories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        <div className="community-summary">
          <span><strong>{filtered.length}</strong> de {communityBuilds.length} builds · todas válidas para T7.0</span>
          <span className="muted small">Los objetos de otros tiers se normalizan a T7 y las habilidades se validan contra cada objeto; pulsa «T7 adaptada» para ver sustituciones.</span>
        </div>
        <div className="library-body community-body">
          {visible.length === 0 && <div className="muted">Ninguna build coincide con los filtros.</div>}
          {visible.map((b) => (
            <div key={b.id} className="library-row community-row">
              <div className="library-row-info">
                <strong title={b.build.name}>{b.role || b.build.name}</strong>
                <small>
                  <span className="community-cat">{b.categoryLabel}</span> · {itemName(b.build.weapon)} · {b.compName} · {b.contentLabel}
                </small>
                {b.adaptations.length > 0 && (
                  <details className="community-adapt" title="Cambios aplicados para adaptar la build a T7.0">
                    <summary>Adaptada a T7.0 ({b.adaptations.length} ajustes)</summary>
                    <ul>{b.adaptations.map((a, i) => <li key={i}>{a}</li>)}</ul>
                  </details>
                )}
              </div>
              <div className="library-row-icons">
                <ItemIcon id={b.build.weapon} size={34} />
                {b.build.offhand && <ItemIcon id={b.build.offhand} size={22} />}
                <ItemIcon id={b.build.armor} size={22} />
                <ItemIcon id={b.build.head} size={22} />
                <ItemIcon id={b.build.shoes} size={22} />
              </div>
              <div className="library-row-actions">
                <button type="button" className="btn small primary" onClick={() => { onLoad(JSON.parse(JSON.stringify(b.build)) as Build, b); onClose(); }}>Cargar</button>
              </div>
            </div>
          ))}
          {filtered.length > PAGE_LIMIT && (
            <div className="muted small pad">Mostrando las primeras {PAGE_LIMIT} builds de {filtered.length}. Usa la búsqueda o los filtros para afinar.</div>
          )}
        </div>
        <footer className="modal-footer">
          <span className="muted small community-credit">Fuente: <a className="inline-link" href={communitySource.page} target="_blank" rel="noreferrer">{communitySource.name} <ExternalLink size={11} /></a> · <a className="inline-link" href={communitySource.repository} target="_blank" rel="noreferrer">repositorio</a> · commit {commitShort}</span>
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
