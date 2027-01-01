import type { Account, Trade } from '../types';
import { rMultiple } from './calc';

const COLUMNS = [
  'id',
  'cuenta',
  'simbolo',
  'direccion',
  'apertura',
  'cierre',
  'cantidad',
  'entrada',
  'salida',
  'stop',
  'objetivo',
  'resultado',
  'comisiones',
  'riesgo',
  'r',
  'estrategia',
  'sesion',
  'etiquetas',
  'errores',
  'emocion_antes',
  'emocion_despues',
  'mae',
  'mfe',
  'ejecucion',
  'notas',
] as const;

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r;]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV de operaciones, con BOM para que Excel lo abra en UTF-8. */
export function tradesToCsv(trades: Trade[], accounts: Account[] = []): string {
  const nameOf = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? '';
  const lines = [COLUMNS.join(',')];
  const ordered = [...trades].sort((a, b) => (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt));
  for (const trade of ordered) {
    const r = rMultiple(trade);
    lines.push(
      [
        trade.id,
        nameOf(trade.accountId),
        trade.symbol,
        trade.direction,
        trade.openedAt,
        trade.closedAt ?? '',
        trade.quantity,
        trade.entryPrice,
        trade.exitPrice ?? '',
        trade.stopLoss ?? '',
        trade.takeProfit ?? '',
        trade.closedAt ? trade.pnl : '',
        trade.fees,
        trade.riskAmount ?? '',
        r === null ? '' : Number(r.toFixed(4)),
        trade.strategy,
        trade.session,
        (trade.tags || []).join('|'),
        (trade.mistakeTags || []).join('|'),
        trade.emotionBefore ?? '',
        trade.emotionAfter ?? '',
        trade.maePrice ?? '',
        trade.mfePrice ?? '',
        trade.execution ?? '',
        trade.notes ?? '',
      ]
        .map(cell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
