import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X, Star, Check, Plus, ImagePlus, Trash2 } from 'lucide-react';
import { claimDialogFocus, restoreOpener } from '../lib/focusRestore';
import { formatForInput, numberHint, parseNumber, type NumberKind } from '../lib/numbers';
import { imagesFromDataTransfer, storage, storeImage } from '../lib/storage';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableIn(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
  );
}

function trapTab(event: KeyboardEvent, root: HTMLElement) {
  if (event.key !== 'Tab') return;
  const items = focusableIn(root);
  if (!items.length) {
    event.preventDefault();
    root.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function setRootInert(inert: boolean) {
  const root = document.getElementById('root');
  if (!root) return;
  if (inert) root.setAttribute('inert', '');
  else root.removeAttribute('inert');
}

let lastOpener: HTMLElement | null = null;

function rememberOpener() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (active.closest('[role="dialog"], [data-lightbox]')) return;
  lastOpener = active;
}

let lastLightboxOpener: HTMLElement | null = null;

function rememberLightboxOpener() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (active.closest('[data-lightbox]')) return;
  lastLightboxOpener = active;
}

type FieldA11y = {
  id: string;
  labelId: string;
  describedBy?: string;
};

const FieldContext = createContext<FieldA11y | null>(null);

function describedBy(...ids: Array<string | undefined>) {
  const value = ids.filter(Boolean).join(' ');
  return value || undefined;
}

function containsGroupControl(node: ReactNode): boolean {
  let found = false;
  Children.forEach(node, (child) => {
    if (!isValidElement(child) || found) return;
    const type = child.type;
    if (type === Rating || type === Segmented || type === ColorPicker || type === ImageDrop || type === MoodPicker || type === RadioPills) {
      found = true;
      return;
    }
    const nested = (child.props as { children?: ReactNode }).children;
    if (nested && containsGroupControl(nested)) found = true;
  });
  return found;
}

function assignFieldControl(node: ReactNode, field: FieldA11y, assigned: { current: boolean }): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement(child)) return child;
    const element = child as ReactElement<Record<string, unknown>>;
    const type = element.type;
    const isNative = type === 'input' || type === 'select' || type === 'textarea';
    if (isNative && !assigned.current && element.props.type !== 'hidden' && element.props.type !== 'checkbox') {
      assigned.current = true;
      return cloneElement(element, {
        id: (element.props.id as string | undefined) ?? field.id,
        'aria-describedby': describedBy(element.props['aria-describedby'] as string | undefined, field.describedBy),
      });
    }
    if (element.props?.children) {
      return cloneElement(element, {
        children: assignFieldControl(element.props.children as ReactNode, field, assigned),
      });
    }
    return child;
  });
}

/* ------------------------------- Modal ------------------------------- */

export function Modal({
  title,
  subtitle,
  headerExtra,
  onClose,
  children,
  footer,
  wide,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  rememberOpener();
  if (!openerRef.current) openerRef.current = lastOpener;

  useEffect(() => {
    claimDialogFocus();
    setRootInert(true);
    const dialog = dialogRef.current;
    const preferred =
      dialog?.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ??
      dialog?.querySelector<HTMLElement>('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button') ??
      focusableIn(dialog ?? document.body)[0] ??
      dialog;
    preferred?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.querySelector('[data-lightbox]')) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (dialog) trapTab(event, dialog);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (!document.querySelector('[data-lightbox]')) setRootInert(false);
      restoreOpener(openerRef.current);
    };
  }, []);

  return createPortal(
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className={[wide ? 'modal wide' : 'modal', className].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal-head">
          <div className="modal-head-text">
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
          </div>
          {headerExtra}
          <button className="btn btn-ghost btn-icon spacer" onClick={onClose} aria-label="Cerrar" title="Cerrar">
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------- Campos ------------------------------- */

export function Field({
  label,
  hint,
  error,
  group,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  /** Controles compuestos (radiogroup, dropzone): la leyenda no activa un botón. */
  group?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const field = { id, labelId, describedBy: describedBy(hintId, errorId) };
  const assigned = { current: false };
  const grouped = group ?? containsGroupControl(children);

  return (
    <FieldContext.Provider value={field}>
      <div className="field">
        {grouped ? (
          <span className="field-caption" id={labelId}>
            {label}
          </span>
        ) : (
          <label id={labelId} htmlFor={id}>
            {label}
          </label>
        )}
        {grouped ? children : assignFieldControl(children, field, assigned)}
        {hint && (
          <span className="field-hint" id={hintId}>
            {hint}
          </span>
        )}
        {error && (
          <span className="field-error" id={errorId}>
            {error}
          </span>
        )}
      </div>
    </FieldContext.Provider>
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
  const autoId = useId();
  const field = useContext(FieldContext);
  const id = field?.id ?? autoId;
  const hintId = `${autoId}-hint`;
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
        id={id}
        className="input num"
        inputMode="decimal"
        placeholder={placeholder}
        step={step}
        value={draft}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(field?.describedBy, hint ? hintId : undefined)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = parseNumber(raw, kind);
          if (parsed !== null && Number.isNaN(parsed)) return;
          lastValue.current = parsed;
          onChange(parsed);
        }}
      />
      {hint && (
        <span id={hintId} className={`number-hint${hint.invalid ? ' bad' : ''}`}>
          {hint.text}
        </span>
      )}
    </div>
  );
}

/* ------------------------------ Etiquetas ------------------------------ */

export function TagInput({
  tags,
  onChange,
  placeholder = 'Añade etiqueta y pulsa Enter',
  suggestions = [],
  label,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
  label?: string;
}) {
  const [draft, setDraft] = useState('');
  const field = useContext(FieldContext);
  const autoId = useId();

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
            <button type="button" onClick={() => onChange(tags.filter((t) => t !== tag))} aria-label={`Quitar ${tag}`} title={`Quitar ${tag}`}>
              <X size={11} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={field?.id ?? autoId}
          aria-label={field ? undefined : label ?? placeholder}
          aria-describedby={field?.describedBy}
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
            <button key={s} type="button" className="tag" style={{ cursor: 'pointer' }} onClick={() => add(s)}>
              <Plus size={10} aria-hidden="true" /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Valoracion ------------------------------ */

function moveRadio<T>(
  event: ReactKeyboardEvent,
  values: T[],
  current: T | null,
  onChange: (value: T) => void
) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key) || !values.length) return;
  event.preventDefault();
  const index = current === null ? -1 : values.indexOf(current);
  let next = 0;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = values.length - 1;
  else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % values.length;
  else next = index <= 0 ? values.length - 1 : index - 1;
  onChange(values[next]);
  const group = event.currentTarget;
  requestAnimationFrame(() => {
    group.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  });
}

export function Rating({
  value,
  onChange,
  max = 5,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  max?: number;
}) {
  const field = useContext(FieldContext);
  const values = Array.from({ length: max }, (_, i) => i + 1);
  const tabValue = value ?? 1;

  return (
    <div
      className="rating"
      role="radiogroup"
      tabIndex={-1}
      aria-labelledby={field?.labelId}
      aria-label={field ? undefined : 'Valoración'}
      aria-describedby={field?.describedBy}
      onKeyDown={(event) =>
        moveRadio(event, values, value, (next) => onChange(next))
      }
    >
      {values.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} de ${max}`}
          title={`${n} de ${max}`}
          tabIndex={n === tabValue ? 0 : -1}
          className={value !== null && n <= value ? 'on' : ''}
          onClick={() => onChange(value === n ? null : n)}
        >
          <Star size={17} fill={value !== null && n <= value ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

const MOODS = [
  { emoji: '😖', label: 'Muy mal' },
  { emoji: '😕', label: 'Mal' },
  { emoji: '😐', label: 'Neutro' },
  { emoji: '🙂', label: 'Bien' },
  { emoji: '😎', label: 'Muy bien' },
];

export function MoodPicker({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const values = MOODS.map((_, i) => i + 1);
  const tabValue = value ?? 1;

  return (
    <div
      className="mood-picker"
      role="radiogroup"
      tabIndex={-1}
      aria-label="Cómo me sentí"
      onKeyDown={(event) => moveRadio(event, values, value, (next) => onChange(next))}
    >
      {MOODS.map((mood, i) => {
        const n = i + 1;
        return (
          <button
            key={mood.label}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={mood.label}
            title={mood.label}
            tabIndex={n === tabValue ? 0 : -1}
            className={value === n ? 'on' : ''}
            onClick={() => onChange(value === n ? null : n)}
          >
            <span aria-hidden="true">{mood.emoji}</span>
            <span className="mood-label">{mood.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function moodEmoji(value: number | null) {
  return value ? MOODS[value - 1]?.emoji : null;
}

export function moodLabel(value: number | null) {
  return value ? MOODS[value - 1]?.label ?? null : null;
}

/* ------------------------------- Imagenes ------------------------------- */

/** Zona para soltar, pegar o elegir imagenes. Devuelve urls ya guardadas. */
export function ImageDrop({ onAdd }: { onAdd: (urls: string[]) => void }) {
  const [over, setOver] = useState(false);
  const field = useContext(FieldContext);

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    const urls: string[] = [];
    for (const file of files) urls.push(await storeImage(file));
    onAdd(urls);
  };

  return (
    <button
      type="button"
      className={over ? 'dropzone over' : 'dropzone'}
      aria-labelledby={field?.labelId}
      aria-describedby={field?.describedBy}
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
      <ImagePlus size={19} style={{ marginBottom: 4 }} aria-hidden="true" />
      <div>Arrastra capturas aquí, pégalas con Ctrl+V o haz clic para buscarlas</div>
    </button>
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
      {images.map((url, index) => (
        <div className="thumb" key={url}>
          <button
            type="button"
            className="thumb-open"
            onClick={() => onOpen?.(url)}
            aria-label={`Ver captura ${index + 1}`}
            title={`Ver captura ${index + 1}`}
          >
            <img src={url} alt="" />
          </button>
          {onRemove && (
            <button type="button" onClick={() => onRemove(url)} aria-label={`Quitar captura ${index + 1}`} title={`Quitar captura ${index + 1}`}>
              <Trash2 size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function Lightbox({ src, onClose, alt = 'Captura ampliada' }: { src: string; onClose: () => void; alt?: string }) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  rememberLightboxOpener();
  if (!openerRef.current) openerRef.current = lastLightboxOpener;

  useEffect(() => {
    claimDialogFocus();
    const root = document.getElementById('root');
    const alreadyInert = Boolean(root?.hasAttribute('inert'));
    if (!alreadyInert) setRootInert(true);
    closeRef.current?.focus();
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('[data-lightbox]')) closeRef.current?.focus();
    });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (dialogRef.current) trapTab(event, dialogRef.current);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      if (!alreadyInert) setRootInert(false);
      restoreOpener(openerRef.current);
    };
  }, []);

  return createPortal(
    <div
      ref={dialogRef}
      className="lightbox"
      data-lightbox=""
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      tabIndex={-1}
    >
      <div
        className="lightbox-dismiss"
        role="presentation"
        onClick={onClose}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <button ref={closeRef} type="button" className="btn lightbox-close" onClick={onClose} aria-label="Cerrar captura" title="Cerrar captura">
        <X size={17} aria-hidden="true" />
        Cerrar
      </button>
      <img src={src} alt={alt} />
    </div>,
    document.body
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
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 8000);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="toast">
      <Check size={14} className="pos" aria-hidden="true" />
      <span>{message}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
        Cerrar
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; className?: string }[];
  onChange: (value: T) => void;
  label?: string;
}) {
  const field = useContext(FieldContext);
  const values = options.map((option) => option.value);
  const tabValue = values.includes(value) ? value : values[0];

  return (
    <div
      className="segmented"
      role="radiogroup"
      tabIndex={-1}
      aria-labelledby={field?.labelId}
      aria-label={field ? undefined : label}
      aria-describedby={field?.describedBy}
      onKeyDown={(event) => moveRadio(event, values, value, onChange)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          tabIndex={option.value === tabValue ? 0 : -1}
          className={value === option.value ? `on ${option.className || ''}` : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function RadioPills<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; ariaLabel?: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  const values = options.map((option) => option.value);
  const tabValue = values.includes(value) ? value : values[0];
  return (
    <div
      className="row wrap"
      role="radiogroup"
      tabIndex={-1}
      aria-label={label}
      style={{ gap: 6 }}
      onKeyDown={(event) => moveRadio(event, values, values.includes(value) ? value : null, onChange)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          aria-label={option.ariaLabel}
          tabIndex={option.value === tabValue ? 0 : -1}
          className={value === option.value ? 'account-pill on' : 'account-pill'}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export const COLOR_NAMES: Record<string, string> = {
  '#3d9bff': 'Azul',
  '#39ff14': 'Verde',
  '#ff6b6b': 'Rojo',
  '#ffc14d': 'Ámbar',
  '#bf00ff': 'Violeta',
  '#00e5ff': 'Cian',
  '#ff5ec4': 'Rosa',
  '#ffd700': 'Dorado',
};

export function ColorPicker({
  value,
  colors,
  onChange,
}: {
  value: string;
  colors: string[];
  onChange: (color: string) => void;
}) {
  const field = useContext(FieldContext);
  return (
    <div
      className="row wrap"
      role="radiogroup"
      tabIndex={-1}
      aria-labelledby={field?.labelId}
      aria-label={field ? undefined : 'Color'}
      style={{ gap: 6 }}
      onKeyDown={(event) => moveRadio(event, colors, value, onChange)}
    >
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={COLOR_NAMES[color] ?? color}
          title={COLOR_NAMES[color] ?? color}
          tabIndex={color === (colors.includes(value) ? value : colors[0]) ? 0 : -1}
          onClick={() => onChange(color)}
          style={{
            width: 24,
            height: 24,
            background: color,
            border: value === color ? '2px solid var(--text)' : '2px solid transparent',
            cursor: 'pointer',
          }}
        />
      ))}
    </div>
  );
}
