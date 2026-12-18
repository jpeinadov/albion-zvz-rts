import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { sfx } from './audio';

export function SfxControls() {
  const [prefs, setPrefs] = useState(() => sfx.getPrefs());
  useEffect(() => sfx.subscribe(() => setPrefs(sfx.getPrefs())), []);
  return (
    <div className="sfx-controls" role="group" aria-label="Sonido de batalla">
      <button
        type="button"
        className={'btn tiny ghost cam-icon' + (prefs.enabled ? ' active' : '')}
        aria-pressed={prefs.enabled}
        aria-label={prefs.enabled ? 'Silenciar sonido' : 'Activar sonido'}
        title={prefs.enabled ? 'Sonido procedural activado (clic para silenciar)' : 'Sonido silenciado (clic para activar)'}
        onClick={() => sfx.setEnabled(!prefs.enabled)}
      >
        {prefs.enabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
      </button>
      {prefs.enabled && (
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={prefs.volume}
          aria-label="Volumen del sonido"
          title={'Volumen: ' + Math.round(prefs.volume * 100) + '%'}
          onChange={(e) => sfx.setVolume(Number(e.target.value))}
        />
      )}
    </div>
  );
}
