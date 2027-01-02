import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, Pencil, Image as ImageIcon } from 'lucide-react';
import type { Currency, Trade } from '../types';
import { rMultiple, tradeDay } from '../lib/calc';
import { dateTime, duration, money, number as fmtNumber, shortDate, timeOnly } from '../lib/format';

type SortKey = 'date' | 'symbol' | 'pnl' | 'r';

export function TradesTable({
  trades,
  currency,
  onEdit,
  onOpen,
  showAccount,
  accountName,
  caption = 'Listado de operaciones',
}: {
  trades: Trade[];
  currency: Currency;
  onEdit: (trade: Trade) => void;
  onOpen?: (trade: Trade) => void;
  showAccount?: boolean;
  accountName?: (id: string | null) => string;
  caption?: string;
}) {
  const [sort, setSort] = useState<SortKey>('date');
  const [asc, setAsc] = useState(false);

  const sorted = useMemo(() => {
    const list = [...trades];
    list.sort((a, b) => {
      let diff = 0;
      if (sort === 'date') diff = (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt);
      else if (sort === 'symbol') diff = a.symbol.localeCompare(b.symbol);
      else if (sort === 'pnl') diff = a.pnl - b.pnl;
      else diff = (rMultiple(a) ?? -999) - (rMultiple(b) ?? -999);
      return asc ? diff : -diff;
    });
    return list;
  }, [trades, sort, asc]);

  const toggleSort = (key: SortKey) => {
    if (sort === key) setAsc((v) => !v);
    else {
      setSort(key);
      setAsc(false);
    }
  };

  const header = (key: SortKey, label: string, right = false) => (
    <th
      scope="col"
      aria-sort={sort === key ? (asc ? 'ascending' : 'descending') : 'none'}
      className={`sortable${right ? ' right' : ''}`}
    >
      <button type="button" className="th-sort" onClick={() => toggleSort(key)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          {label}
          {sort === key && (asc ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />)}
        </span>
      </button>
    </th>
  );

  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {header('date', 'Fecha')}
            {header('symbol', 'Símbolo')}
            <th scope="col">Dir.</th>
            {showAccount && <th scope="col">Cuenta</th>}
            <th scope="col" className="right">Entrada</th>
            <th scope="col" className="right">Salida</th>
            <th scope="col" className="right">Tamaño</th>
            <th scope="col">Duración</th>
            {header('r', 'R', true)}
            {header('pnl', 'Resultado', true)}
            <th scope="col">Estrategia</th>
            <th scope="col">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((trade) => {
            const r = rMultiple(trade);
            const open = !trade.closedAt;
            return (
              <tr
                key={trade.id}
                onClick={() => (onOpen ? onOpen(trade) : onEdit(trade))}
                onDoubleClick={() => onEdit(trade)}
                style={{ cursor: 'pointer' }}
              >
                <td>
                  <button
                    type="button"
                    className="row-open"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpen) onOpen(trade);
                      else onEdit(trade);
                    }}
                  >
                    <span>{shortDate(tradeDay(trade))}</span>
                    <span className="faint" style={{ fontSize: 11 }}>
                      {timeOnly(trade.openedAt)}
                    </span>
                    <span className="sr-only">
                      {trade.symbol}, {shortDate(tradeDay(trade))}
                    </span>
                  </button>
                </td>
                <td>
                  <span className="sym">{trade.symbol}</span>
                  {trade.images.length > 0 && (
                    <ImageIcon size={11} className="faint" style={{ marginLeft: 5, verticalAlign: 'middle' }} />
                  )}
                </td>
                <td>
                  <span className={trade.direction === 'long' ? 'badge green' : 'badge red'}>
                    {trade.direction === 'long' ? 'Largo' : 'Corto'}
                  </span>
                </td>
                {showAccount && <td className="dim">{accountName?.(trade.accountId) ?? '—'}</td>}
                <td className="right num">{trade.entryPrice ? fmtNumber(trade.entryPrice, 5).replace(/,?0+$/, '') : '—'}</td>
                <td className="right num">
                  {trade.exitPrice !== null ? fmtNumber(trade.exitPrice, 5).replace(/,?0+$/, '') : '—'}
                </td>
                <td className="right num">{fmtNumber(trade.quantity, 2).replace(/,00$/, '')}</td>
                <td className="dim" style={{ fontSize: 12 }}>
                  {open ? <span className="badge amber">Abierta</span> : duration(trade.openedAt, trade.closedAt)}
                </td>
                <td className={`right num ${r === null ? 'faint' : r >= 0 ? 'pos' : 'neg'}`}>
                  {r === null ? '—' : `${r > 0 ? '+' : ''}${fmtNumber(r, 2)}`}
                </td>
                <td className={`right num ${open ? 'faint' : trade.pnl > 0 ? 'pos' : trade.pnl < 0 ? 'neg' : 'dim'}`} style={{ fontWeight: 650 }}>
                  {open ? '—' : `${trade.pnl > 0 ? '+' : ''}${money(trade.pnl, currency)}`}
                </td>
                <td className="dim" style={{ fontSize: 12 }}>
                  {trade.strategy || '—'}
                  {trade.tags.length > 0 && (
                    <span className="faint"> · {trade.tags.slice(0, 2).join(', ')}</span>
                  )}
                </td>
                <td>
                  <div className="actions">
                    {onOpen && (
                      <button
                        className="btn btn-ghost btn-icon"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(trade);
                        }}
                        aria-label={`Ver detalle de ${trade.symbol}`}
                        title={`Ver detalle de ${trade.symbol}`}
                      >
                        <Eye size={13} />
                      </button>
                    )}
                    <button
                      className="btn btn-ghost btn-icon"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(trade);
                      }}
                      aria-label={`Editar ${trade.symbol}`}
                      title={`Editar ${trade.symbol}`}
                    >
                      <Pencil size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Tarjeta compacta de una operacion, para enlazarla desde un journal. */
export function TradeChip({
  trade,
  currency,
  onOpen,
}: {
  trade: Trade | undefined;
  currency: Currency;
  onOpen?: () => void;
}) {
  if (!trade) {
    return (
      <div className="trade-chip faint" style={{ fontSize: 12.5 }}>
        La operación enlazada ya no existe
      </div>
    );
  }
  const r = rMultiple(trade);
  return (
    <div className="trade-chip">
      <span className={trade.direction === 'long' ? 'badge green' : 'badge red'}>
        {trade.direction === 'long' ? 'L' : 'C'}
      </span>
      <span className="sym">{trade.symbol}</span>
      <span className="faint" style={{ fontSize: 12 }}>
        {dateTime(trade.openedAt)}
      </span>
      {r !== null && (
        <span className={r >= 0 ? 'badge green' : 'badge red'}>
          {r > 0 ? '+' : ''}
          {fmtNumber(r, 2)} R
        </span>
      )}
      <span className={`spacer num ${trade.pnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 650 }}>
        {trade.pnl > 0 ? '+' : ''}
        {money(trade.pnl, currency)}
      </span>
      {onOpen && (
        <button className="btn btn-ghost btn-icon" onClick={onOpen} aria-label={`Ver operación ${trade.symbol}`} title={`Ver operación ${trade.symbol}`}>
          <Eye size={14} />
        </button>
      )}
    </div>
  );
}
