import type { Currency } from '../types';

const LOCALE = 'es-ES';

const currencyFormatters = new Map<string, Intl.NumberFormat>();

function currencyFormatter(currency: Currency, decimals: number) {
  const key = `${currency}:${decimals}`;
  let fmt = currencyFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(LOCALE, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    currencyFormatters.set(key, fmt);
  }
  return fmt;
}

/** 1234.5 -> "1.234,50 €" */
export function money(value: number, currency: Currency = 'EUR', decimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return currencyFormatter(currency, decimals).format(value);
}

/** Version corta para celdas estrechas: 1234.5 -> "+1.235 €" */
export function moneyShort(value: number, currency: Currency = 'EUR') {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? 0 : abs >= 100 ? 1 : 2;
  const sign = value > 0 ? '+' : '';
  return sign + currencyFormatter(currency, decimals).format(value);
}

export function signedMoney(value: number, currency: Currency = 'EUR') {
  return (value > 0 ? '+' : '') + money(value, currency);
}

/** Importe corto con espacio normal, para poder saltar de linea antes del simbolo. */
export function calendarMoney(value: number, currency: Currency = 'EUR') {
  return moneyShort(value, currency).replace(/[\u00a0\u202f]/g, ' ');
}

/** Separa cifra y simbolo sin perder el espacio de la convencion es-ES (`+10.112 €`, `+10.112 US$`). */
export function splitCalendarMoney(value: number, currency: Currency = 'EUR') {
  const text = calendarMoney(value, currency);
  const split = text.lastIndexOf(' ');
  if (split < 0) return { amount: text, symbol: '', text };
  return { amount: text.slice(0, split), symbol: text.slice(split + 1), text };
}

export function percent(value: number, decimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(decimals).replace('.', ',')} %`;
}

export function number(value: number, decimals = 2) {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function ratio(value: number, decimals = 2) {
  if (!Number.isFinite(value)) return '∞';
  return number(value, decimals);
}

/* ----------------------------- Fechas ----------------------------- */

const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function monthName(monthIndex: number) {
  return MONTHS[monthIndex] ?? '';
}

/** "2026-09-20" -> "20 sept 2026" */
export function shortDate(dayKey: string) {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** "2026-09-20" -> "domingo, 20 de septiembre" */
export function longDate(dayKey: string) {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

/** "2026-09-20T14:30" -> "20/09/2026 14:30" */
export function dateTime(iso: string | null) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function timeOnly(iso: string | null) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
}

/** Duracion entre apertura y cierre, en formato humano. */
export function duration(from: string, to: string | null) {
  if (!to) return '—';
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} d ${hours % 24} h`;
}
