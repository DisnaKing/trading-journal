import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X, Star, Check, Plus, ImagePlus, Trash2 } from 'lucide-react';
import { formatForInput, numberHint, parseNumber, type NumberKind } from '../lib/numbers';
import { imagesFromDataTransfer, storage, storeImage } from '../lib/storage';

/* ------------------------------- Modal ------------------------------- */

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? 'modal wide' : 'modal'} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-icon spacer" onClick={onClose} aria-label="Cerrar">
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------- Campos ------------------------------- */

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/* Registro de campos numericos invalidos: el formulario que lo use no debe
   guardar mientras haya alguno. */
type ValidityReport = (id: string, invalid: boolean) => void;
const NumberValidityContext = createContext<ValidityReport | null>(null);

export function useNumberValidity() {
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const report = useCallback<ValidityReport>((id, invalid) => {
    setBad((prev) => {
      if (prev.has(id) === invalid) return prev;
      const next = new Set(prev);
      if (invalid) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const Provider = useCallback(
    ({ children }: { children: ReactNode }) => (
      <NumberValidityContext.Provider value={report}>{children}</NumberValidityContext.Provider>
    ),
    [report]
  );
  return { hasInvalid: bad.size > 0, Provider };
}

/**
 * Input numerico: acepta coma o punto (ver lib/numbers.ts), deja el campo vacio
 * sin forzar 0 y avisa si no entiende lo escrito. Mientras haya un numero
 * invalido, onChange no se llama (nunca llega NaN) y el formulario debe bloquear
 * el guardado con useNumberValidity.
 */
export function NumberInput({
  value,
  onChange,
  kind,
  placeholder,
  step,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  /** 'price': precios, porcentajes, ratios, recuentos. 'amount': cantidades y dinero. */
  kind: NumberKind;
  placeholder?: string;
  step?: string;
}) {
  const [draft, setDraft] = useState(formatForInput(value));
  const lastValue = useRef(value);
  const id = useId();
  const report = useContext(NumberValidityContext);

  // Si el valor cambia desde fuera (por ejemplo, un PnL recalculado), se refleja.
  useEffect(() => {
    if (value !== lastValue.current) {
      lastValue.current = value;
      setDraft(formatForInput(value));
    }
  }, [value]);

  const hint = numberHint(draft, kind);
  const invalid = hint?.invalid ?? false;

  useEffect(() => {
    report?.(id, invalid);
  }, [report, id, invalid]);
  useEffect(() => () => report?.(id, false), [report, id]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
      <input
        className="input num"
        inputMode="decimal"
        placeholder={placeholder}
        step={step}
        value={draft}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = parseNumber(raw, kind);
          if (parsed !== null && Number.isNaN(parsed)) return;
          lastValue.current = parsed;
          onChange(parsed);
        }}
      />
      {hint && <span className={`number-hint${hint.invalid ? ' bad' : ''}`}>{hint.text}</span>}
    </div>
  );
}

/* ------------------------------ Etiquetas ------------------------------ */

export function TagInput({
  tags,
  onChange,
  placeholder = 'Añade etiqueta y pulsa Enter',
  suggestions = [],
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState('');

  const add = (raw: string) => {
    const value = raw.trim().replace(/^#/, '');
    if (!value || tags.includes(value)) return;
    onChange([...tags, value]);
    setDraft('');
  };

  const free = suggestions.filter((s) => !tags.includes(s)).slice(0, 6);

  return (
    <div>
      <div className="tag-input-wrap">
        {tags.map((tag) => (
          <span className="tag" key={tag}>
            {tag}
            <button onClick={() => onChange(tags.filter((t) => t !== tag))} aria-label={`Quitar ${tag}`}>
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          placeholder={tags.length ? '' : placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(draft);
            } else if (e.key === 'Backspace' && !draft && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={() => add(draft)}
        />
      </div>
      {free.length > 0 && (
        <div className="row wrap" style={{ marginTop: 6, gap: 5 }}>
          {free.map((s) => (
            <button key={s} className="tag" style={{ cursor: 'pointer' }} onClick={() => add(s)}>
              <Plus size={10} /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Valoracion ------------------------------ */

export function Rating({
  value,
  onChange,
  max = 5,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  max?: number;
}) {
  return (
    <div className="rating">
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          className={value !== null && n <= value ? 'on' : ''}
          title={`${n} de ${max}`}
          onClick={() => onChange(value === n ? null : n)}
        >
          <Star size={17} fill={value !== null && n <= value ? 'currentColor' : 'none'} />
        </button>
      ))}
    </div>
  );
}

const MOODS = ['😖', '😕', '😐', '🙂', '😎'];

export function MoodPicker({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <div className="mood-picker">
      {MOODS.map((emoji, i) => (
        <button
          key={emoji}
          className={value === i + 1 ? 'on' : ''}
          onClick={() => onChange(value === i + 1 ? null : i + 1)}
          title={['Muy mal', 'Mal', 'Neutro', 'Bien', 'Muy bien'][i]}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function moodEmoji(value: number | null) {
  return value ? MOODS[value - 1] : null;
}

/* ------------------------------- Imagenes ------------------------------- */

/** Zona para soltar, pegar o elegir imagenes. Devuelve urls ya guardadas. */
export function ImageDrop({ onAdd }: { onAdd: (urls: string[]) => void }) {
  const [over, setOver] = useState(false);

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    const urls: string[] = [];
    for (const file of files) urls.push(await storeImage(file));
    onAdd(urls);
  };

  return (
    <div
      className={over ? 'dropzone over' : 'dropzone'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void handleFiles(imagesFromDataTransfer(e.dataTransfer));
      }}
      onClick={async () => onAdd(await storage.pickImages())}
    >
      <ImagePlus size={19} style={{ marginBottom: 4 }} />
      <div>Arrastra capturas aquí, pégalas con Ctrl+V o haz clic para buscarlas</div>
    </div>
  );
}

export function Thumbs({
  images,
  onRemove,
  onOpen,
}: {
  images: string[];
  onRemove?: (url: string) => void;
  onOpen?: (url: string) => void;
}) {
  if (!images.length) return null;
  return (
    <div className="thumbs">
      {images.map((url) => (
        <div className="thumb" key={url}>
          <img src={url} alt="" onClick={() => onOpen?.(url)} />
          {onRemove && (
            <button onClick={() => onRemove(url)} aria-label="Quitar imagen">
              <Trash2 size={11} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="lightbox" onClick={onClose}>
      <img src={src} alt="" />
    </div>
  );
}

/** Captura Ctrl+V a nivel de pagina para pegar capturas de pantalla. */
export function usePasteImages(onPaste: (urls: string[]) => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const handler = async (e: ClipboardEvent) => {
      const files = imagesFromDataTransfer(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      const urls: string[] = [];
      for (const file of files) urls.push(await storeImage(file));
      onPaste(urls);
    };
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, [onPaste, enabled]);
}

/* -------------------------------- Varios -------------------------------- */

export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 2200);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="toast">
      <Check size={14} className="pos" />
      {message}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; className?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented">
      {options.map((option) => (
        <button
          key={option.value}
          className={value === option.value ? `on ${option.className || ''}` : ''}
          onClick={() => onChange(option.value)}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
