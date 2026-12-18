import { useMemo, useState } from 'react';
import { Check, Clipboard, ClipboardCheck, Code, Download, X } from 'lucide-react';
import type { Build } from '../engine/types';
import { decodeBuildCode, encodeBuildCode } from '../engine/buildShare';

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* usa el método clásico */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function BuildCodeModal({ current, onLoad, onClose }: { current: Build; onLoad: (build: Build, notice: string) => void; onClose: () => void }) {
  const exportCode = useMemo(() => {
    try { return encodeBuildCode(current); } catch { return ''; }
  }, [current]);
  const [copied, setCopied] = useState(false);
  const [importText, setImportText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const copy = async () => {
    const ok = await copyText(exportCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } else {
      setError('No se pudo copiar al portapapeles; selecciona el texto y cópialo manualmente.');
    }
  };
  const importCode = () => {
    setError(null);
    try {
      const build = decodeBuildCode(importText);
      onLoad(build, 'Build «' + (build.name || 'importada') + '» cargada desde el código. Pulsa Aplicar build para usarla.');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal library-modal code-modal">
        <header className="modal-header">
          <div>
            <h2><Code size={19} /> Código de build</h2>
            <p>Comparte esta build con un código corto (<code>AZR1.</code>) o pega uno para cargarla. Se valida contra el dataset T7 al importar.</p>
          </div>
          <button type="button" className="btn ghost icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>
        <div className="library-body code-body">
          <section>
            <h3 className="code-title"><Download size={14} /> Exportar build actual</h3>
            <div className="code-row">
              <textarea className="code-textarea" readOnly rows={3} value={exportCode} onFocus={(e) => e.currentTarget.select()} aria-label="Código de la build actual" />
              <button type="button" className="btn small primary" onClick={copy}>{copied ? <><ClipboardCheck size={14} /> Copiado</> : <><Clipboard size={14} /> Copiar</>}</button>
            </div>
            <div className="muted small">Build: <strong>{current.name || 'Sin nombre'}</strong> · {current.weapon}</div>
          </section>
          <section>
            <h3 className="code-title"><Clipboard size={14} /> Importar desde código</h3>
            <div className="code-row">
              <textarea
                className="code-textarea"
                rows={3}
                value={importText}
                placeholder="Pega aquí un código AZR1.…"
                onChange={(e) => { setImportText(e.target.value); setError(null); }}
                aria-label="Código de build a importar"
              />
              <button type="button" className="btn small primary" disabled={!importText.trim()} onClick={importCode}><Check size={14} /> Cargar código</button>
            </div>
          </section>
          {error && <div className="notice error">{error}</div>}
        </div>
        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose}>Cerrar</button>
        </footer>
      </div>
    </div>
  );
}
