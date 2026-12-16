/**
 * Lectura de numeros escritos a mano (formato espanol o ingles).
 *
 * Tipos de campo:
 *  - 'price':  precios, porcentajes, ratios y recuentos. Un punto suelto es decimal.
 *  - 'amount': cantidades y dinero. Un punto suelto con 3 cifras detras y 1-3 delante
 *              (que no sean "0") son miles: 234.567 = 234567.
 */
export type NumberKind = 'price' | 'amount';

/** Devuelve el numero, null si esta vacio, o NaN si no se entiende. */
export function parseNumber(raw: string, kind: NumberKind): number | null {
  let s = raw.trim();
  if (s === '' || s === '-') return null;
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1).trim();
  }
  // Espacios (tambien duros) solo como miles en grupos de 3: "1 000 000", "1 000,50".
  if (/\s/.test(s)) {
    const m = /^([1-9]\d{0,2}(?:[ \u00a0\u202f]\d{3})+)(?:([.,])(\d*))?$/.exec(s);
    if (!m) return NaN;
    s = m[1].replace(/[ \u00a0\u202f]/g, '') + (m[2] ? ',' + m[3] : '');
  }
  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return NaN;

  const dots = s.split('.').length - 1;
  const commas = s.split(',').length - 1;
  let intPart: string;
  let frac = '';

  const groupsOk = (text: string, sep: string): string | null => {
    const parts = text.split(sep);
    if (!/^[1-9]\d{0,2}$/.test(parts[0])) return null;
    for (const p of parts.slice(1)) if (!/^\d{3}$/.test(p)) return null;
    return parts.join('');
  };

  if (dots > 0 && commas > 0) {
    const decimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    const at = s.lastIndexOf(decimal);
    const left = s.slice(0, at);
    frac = s.slice(at + 1);
    if (left.includes(decimal) || !/^\d*$/.test(frac)) return NaN;
    const joined = groupsOk(left, thousands);
    if (joined === null) return NaN;
    intPart = joined;
  } else if (commas > 0) {
    if (commas === 1) {
      [intPart, frac] = s.split(',');
    } else {
      const joined = groupsOk(s, ',');
      if (joined === null) return NaN;
      intPart = joined;
    }
  } else if (dots > 1) {
    const joined = groupsOk(s, '.');
    if (joined === null) return NaN;
    intPart = joined;
  } else if (dots === 1) {
    const [before, after] = s.split('.');
    if (kind === 'amount' && /^[1-9]\d{0,2}$/.test(before) && /^\d{3}$/.test(after)) {
      intPart = before + after;
    } else {
      intPart = before;
      frac = after;
    }
  } else {
    intPart = s;
  }

  const n = Number(`${intPart || '0'}.${frac || '0'}`);
  if (!Number.isFinite(n)) return NaN;
  return negative ? -n : n;
}

/** Texto para mostrar un valor guardado: coma decimal, sin miles, sin exponente. */
export function formatForInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  let s = String(value);
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (m) {
    const [, sign, int, frac = '', exp] = m;
    const digits = int + frac;
    const point = int.length + Number(exp);
    if (point <= 0) s = `${sign}0.${'0'.repeat(-point)}${digits}`;
    else if (point >= digits.length) s = `${sign}${digits}${'0'.repeat(point - digits.length)}`;
    else s = `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
  }
  return s.replace('.', ',');
}

/** Formato espanol completo (miles con punto, decimales con coma) sin redondear. */
export function formatSpanish(value: number): string {
  const text = formatForInput(value);
  const negative = text.startsWith('-');
  const [int, frac] = text.replace('-', '').split(',');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped}${frac !== undefined ? ',' + frac : ''}`;
}

/** Linea de ayuda bajo el campo: null si no hace falta. */
export function numberHint(raw: string, kind: NumberKind): { text: string; invalid: boolean } | null {
  const parsed = parseNumber(raw, kind);
  if (parsed === null) return null;
  if (Number.isNaN(parsed)) return { text: 'No entiendo este número', invalid: true };
  const doubtful = raw.includes('.') || /\s/.test(raw.trim()) || /^-?\s*\d+,\d{3}$/.test(raw.trim());
  return doubtful ? { text: `Se guardará: ${formatSpanish(parsed)}`, invalid: false } : null;
}
