import { useState } from 'react';
import { alignPasted, sourceLines } from '@shared/lyrics';

interface Props {
  /** Original lyrics (LRC or plain). */
  text: string;
  translation: string[] | null;
  onDone: (lines: string[]) => void;
  onClose: () => void;
}

const field: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid rgba(255,255,255,0.25)',
  borderRadius: 10,
  background: 'rgba(0,0,0,0.45)',
  color: '#fff',
  font: 'inherit',
  fontSize: 14,
  padding: 8,
  userSelect: 'text'
};

export const pill: React.CSSProperties = {
  border: '1px solid rgba(255,255,255,0.25)',
  background: 'rgba(0,0,0,0.45)',
  color: '#fff',
  borderRadius: 999,
  padding: '4px 12px',
  font: 'inherit',
  fontSize: 13,
  cursor: 'pointer'
};

/** Get a translation: DeepL with your own key, or paste one from anywhere. */
export function LyricsTranslate({ text, translation, onDone, onClose }: Props) {
  const lines = sourceLines(text);
  const [pasted, setPasted] = useState(() => (translation ?? []).filter(Boolean).join('\n'));
  const [key, setKey] = useState('');
  const [askKey, setAskKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const translate = async () => {
    setBusy(true);
    setMessage('');
    try {
      if (key.trim()) await window.gam.setLyricsTranslateKey(key);
      const res = await window.gam.translateLyrics(lines);
      if (res.lines) return onDone(res.lines);
      if (res.needKey) setAskKey(true);
      if (res.error) {
        setMessage(res.error);
        setAskKey(true);
      }
    } catch {
      setMessage('Translation failed');
    }
    setBusy(false);
  };

  const savePasted = async () => {
    const aligned = alignPasted(text, pasted);
    if (!aligned) {
      setMessage(`Paste one line for each original line (${lines.filter(Boolean).length} lines)`);
      return;
    }
    if (await window.gam.saveLyricsTranslation(lines, aligned)) onDone(aligned);
    else setMessage('Could not save');
  };

  return (
    // Clicks and right-clicks here must not reach the player stage underneath.
    <div
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        padding: 12,
        overflowY: 'auto',
        background: 'rgba(10,10,16,0.92)',
        cursor: 'default'
      }}
    >
      <button type="button" style={pill} disabled={busy} onClick={() => void translate()}>
        {busy ? 'Translating...' : 'Translate to English with DeepL'}
      </button>
      {askKey && (
        <input
          type="password"
          value={key}
          placeholder="Paste your DeepL API key, then press Translate"
          onChange={(e) => setKey(e.target.value)}
          style={{ ...field, maxWidth: 440 }}
        />
      )}
      <div style={{ fontSize: 13, opacity: 0.7 }}>or paste a translation, one line per original line</div>
      <textarea
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
        style={{ ...field, maxWidth: 440, flex: 1, minHeight: 60, resize: 'none' }}
      />
      {message && <div style={{ fontSize: 13, color: '#ffb4b4' }}>{message}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        <button
          type="button"
          style={pill}
          onClick={() => {
            void navigator.clipboard.writeText(lines.filter(Boolean).join('\n'));
            setMessage('Original copied');
          }}
        >
          Copy original
        </button>
        <button type="button" style={pill} disabled={!pasted.trim()} onClick={() => void savePasted()}>
          Save pasted
        </button>
        <button type="button" style={pill} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
