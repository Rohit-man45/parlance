import { useState } from 'react';
import { useT } from '../i18n/index.js';
import { isCombiningMark, keyboardFor } from '../lib/keyboards.js';

/**
 * On-screen keyboard for the language being learned.
 * Full-script languages (Hindi, Japanese) open by default so a learner on an
 * English keyboard can type right away; Latin-accent bars open with one tap
 * (or stay open when `defaultOpen` is true).
 */
export default function KeyboardBar({ lang, value, onChange, defaultOpen, id = 'kb' }) {
  const t = useT();
  const kb = keyboardFor(lang);
  const [manual, setManual] = useState(null); // null = follow default
  const [layer, setLayer] = useState(0);

  if (!kb) return null;

  const open = manual ?? (defaultOpen ?? kb.full);
  const safeLayer = layer < kb.layers.length ? layer : 0;
  const nextLayer = (safeLayer + 1) % kb.layers.length;
  const keepFocus = (e) => e.preventDefault();

  const insert = (key) => onChange(`${value}${key}`);
  const backspace = () => onChange([...value].slice(0, -1).join(''));

  return (
    <div className="kb-wrap">
      <div className="kb-bar">
        <button type="button" id={`${id}-toggle`} className={`ghost-btn ${open ? 'is-on' : ''}`} aria-expanded={open} onClick={() => setManual(!open)}>
          {open ? t('kb.hide') : t('kb.show')}
        </button>
        {kb.full && open && kb.layers.length > 1 && (
          <button type="button" id={`${id}-layer`} className="ghost-btn" lang={lang} onPointerDown={keepFocus} onClick={() => setLayer(nextLayer)}>
            {kb.layers[nextLayer].label}
          </button>
        )}
      </div>

      {open && (
        <div className={`kb ${kb.full ? 'is-full' : 'is-strip'}`} dir="ltr" aria-label={t('kb.label')}>
          {kb.layers[safeLayer].rows.map((row, r) => (
            <div className="kb-row" key={r}>
              {row.map((key) => (
                <button type="button" key={key} className="kb-key" lang={lang} onPointerDown={keepFocus} onClick={() => insert(key)}>
                  {isCombiningMark(key) ? `◌${key}` : key}
                </button>
              ))}
            </div>
          ))}
          {kb.full && (
            <div className="kb-row">
              <button type="button" className="kb-key is-space" onPointerDown={keepFocus} onClick={() => insert(' ')}>
                {t('kb.space')}
              </button>
              <button type="button" className="kb-key is-wide" aria-label={t('kb.backspace')} onPointerDown={keepFocus} onClick={backspace}>
                ⌫
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
