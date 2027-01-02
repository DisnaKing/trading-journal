import { useEffect, useRef, useState } from 'react';
import type { Currency } from '../types';
import type { EquityPoint } from '../lib/calc';
import { money, moneyShort, percent, shortDate } from '../lib/format';

/** Mide el ancho real del contenedor para dibujar el SVG en pixeles. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const apply = (next: number) => setWidth(Math.max(1, Math.floor(next)));
    apply(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      apply(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

/* --------------------------- Curva de capital --------------------------- */

export function EquityChart({
  points,
  currency,
  height = 230,
  initialBalance,
}: {
  points: EquityPoint[];
  currency: Currency;
  height?: number;
  initialBalance: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');

  if (points.length < 2) {
    return (
      <div ref={ref} style={{ height, display: 'grid', placeItems: 'center' }} className="faint">
        Aún no hay operaciones cerradas para dibujar la curva
      </div>
    );
  }

  const padLeft = 58;
  const padRight = 12;
  const padTop = 12;
  const padBottom = 24;
  const innerW = Math.max(10, width - padLeft - padRight);
  const innerH = height - padTop - padBottom;

  const values = points.map((p) => p.balance);
  const rawMin = Math.min(...values, initialBalance);
  const rawMax = Math.max(...values, initialBalance);
  // Un poco de aire arriba y abajo para que la linea no toque los bordes.
  const margin = (rawMax - rawMin) * 0.12 || Math.abs(rawMax) * 0.05 || 1;
  const min = rawMin - margin;
  const max = rawMax + margin;

  const x = (i: number) => padLeft + (i / (points.length - 1)) * innerW;
  const y = (value: number) => padTop + innerH - ((value - min) / (max - min || 1)) * innerH;

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${(padTop + innerH).toFixed(1)} L${padLeft},${(padTop + innerH).toFixed(1)} Z`;

  const last = points[points.length - 1].balance;
  const up = last >= initialBalance;
  const stroke = up ? 'var(--green)' : 'var(--red)';

  const ticks = 4;
  const gridValues = Array.from({ length: ticks + 1 }, (_, i) => min + ((max - min) / ticks) * i);

  const active = hover !== null ? points[hover] : null;
  const start = points[0].balance;
  const end = points[points.length - 1].balance;
  const peak = Math.max(...points.map((point) => point.balance));
  let maxDrawdown = 0;
  let peakSoFar = points[0].balance;
  for (const point of points) {
    peakSoFar = Math.max(peakSoFar, point.balance);
    maxDrawdown = Math.max(maxDrawdown, peakSoFar - point.balance);
  }
  const summary = `Curva de capital: inicio ${money(start, currency)}, fin ${money(end, currency)}, máximo ${money(peak, currency)}, máxima caída ${money(maxDrawdown, currency)}.`;

  const pointText = (index: number) => {
    const point = points[index];
    const result = point.pnl === 0 ? '' : `, ${point.pnl > 0 ? '+' : ''}${money(point.pnl, currency)}`;
    return `${shortDate(point.day)}, ${money(point.balance, currency)}${result}`;
  };

  const moveHover = (index: number) => {
    const next = Math.min(points.length - 1, Math.max(0, index));
    setHover(next);
    setAnnouncement(pointText(next));
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={summary}
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={hover ?? points.length - 1}
        aria-valuetext={hover === null ? summary : pointText(hover)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault();
            moveHover((hover ?? points.length - 1) + 1);
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault();
            moveHover((hover ?? points.length - 1) - 1);
          } else if (event.key === 'Home') {
            event.preventDefault();
            moveHover(0);
          } else if (event.key === 'End') {
            event.preventDefault();
            moveHover(points.length - 1);
          }
        }}
      >
      <svg
        className="chart"
        width={width}
        height={height}
        style={{ maxWidth: '100%' }}
        aria-hidden="true"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const rel = e.clientX - box.left - padLeft;
          const index = Math.round((rel / innerW) * (points.length - 1));
          setHover(Math.min(points.length - 1, Math.max(0, index)));
        }}
      >

        {gridValues.map((value, i) => (
          <g key={i}>
            <line className="chart-grid" x1={padLeft} x2={width - padRight} y1={y(value)} y2={y(value)} />
            <text className="chart-axis" x={padLeft - 8} y={y(value) + 3} textAnchor="end">
              {moneyShort(value, currency).replace('+', '')}
            </text>
          </g>
        ))}

        {/* Linea del capital inicial: separa ganancia de perdida. */}
        {initialBalance >= min && initialBalance <= max && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={y(initialBalance)}
            y2={y(initialBalance)}
            stroke="var(--text-faint)"
            strokeDasharray="4 4"
            strokeWidth="1"
            opacity="0.7"
          />
        )}

        {/* Relleno plano y trazo grueso a inglete: sin degradados ni esquinas redondeadas. */}
        <path d={area} fill={stroke} fillOpacity="0.18" />
        <path d={line} fill="none" stroke={stroke} strokeWidth="3" strokeLinejoin="miter" strokeLinecap="butt" />

        {active && hover !== null && (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={padTop}
              y2={padTop + innerH}
              stroke="var(--text-faint)"
              strokeWidth="1"
            />
            <circle cx={x(hover)} cy={y(active.balance)} r="5" fill={stroke} stroke="var(--bg)" strokeWidth="2" />
          </g>
        )}

        <text className="chart-axis" x={padLeft} y={height - 6}>
          {shortDate(points[0].day)}
        </text>
        <text className="chart-axis" x={width - padRight} y={height - 6} textAnchor="end">
          {shortDate(points[points.length - 1].day)}
        </text>
      </svg>

      {active && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            left: Math.min(Math.max(x(hover!) - 70, 4), Math.max(4, width - 150)),
            background: 'var(--surface-3)',
            border: '2px solid var(--border)',
            padding: '6px 10px',
            fontSize: 11.5,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <div className="faint">{shortDate(active.day)}</div>
          <div className="num" style={{ fontWeight: 650 }}>{money(active.balance, currency)}</div>
          {active.pnl !== 0 && (
            <div className={active.pnl > 0 ? 'pos num' : 'neg num'} style={{ fontSize: 11 }}>
              {active.pnl > 0 ? '+' : ''}
              {money(active.pnl, currency)}
            </div>
          )}
        </div>
      )}
      </div>
      <details className="chart-data">
        <summary>Ver datos de la curva</summary>
        <table className="table">
          <caption className="sr-only">Datos de la curva de capital</caption>
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col" className="right">Balance</th>
              <th scope="col" className="right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={`${index}-${point.day}`}>
                <td>{shortDate(point.day)}</td>
                <td className="right num">{money(point.balance, currency)}</td>
                <td className={`right num ${point.pnl > 0 ? 'pos' : point.pnl < 0 ? 'neg' : ''}`}>
                  {point.pnl > 0 ? '+' : ''}
                  {money(point.pnl, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/* ------------------------- Barras horizontales ------------------------- */

export function BarList({
  rows,
  currency,
  emptyText = 'Sin datos todavía',
  max = 8,
}: {
  rows: {
    key: string;
    pnl: number;
    trades: number;
    winRate: number;
    profitFactor?: number;
    avgR?: number | null;
  }[];
  currency: Currency;
  emptyText?: string;
  max?: number;
}) {
  if (!rows.length) return <div className="faint" style={{ fontSize: 12.5 }}>{emptyText}</div>;

  const visible = rows.slice(0, max);
  const scale = Math.max(...visible.map((r) => Math.abs(r.pnl)), 1);
  const rich = visible.some((r) => r.profitFactor !== undefined);

  return (
    <div>
      {visible.map((row) => (
        <div className="bar-row" key={row.key}>
          <span className="label" title={row.key}>
            {row.key}
          </span>
          <span className="bar-track">
            <span
              className="bar-fill"
              style={{
                width: `${(Math.abs(row.pnl) / scale) * 100}%`,
                background: row.pnl >= 0 ? 'var(--green)' : 'var(--red)',
              }}
            />
          </span>
          <span className={row.pnl >= 0 ? 'value pos' : 'value neg'}>
            {row.pnl > 0 ? '+' : ''}
            {money(row.pnl, currency, 0)}
          </span>
          <span className="value faint" style={{ fontSize: 11 }}>
            {row.trades} ops · {row.winRate.toFixed(0)}%
            {row.profitFactor !== undefined && (
              <>
                {' · PF '}
                {Number.isFinite(row.profitFactor) ? row.profitFactor.toFixed(2).replace('.', ',') : '∞'}
                {row.avgR !== undefined && row.avgR !== null ? ` · ${row.avgR.toFixed(2).replace('.', ',')} R` : ''}
              </>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

/* --------------------------- Barra de acierto --------------------------- */

export function WinRateBar({ wins, losses, breakeven }: { wins: number; losses: number; breakeven: number }) {
  const total = wins + losses + breakeven || 1;
  return (
    <div>
      <div className="bar-track" style={{ height: 10 }}>
        <span className="bar-fill" style={{ width: `${(wins / total) * 100}%`, background: 'var(--green)', borderRadius: 0 }} />
        <span className="bar-fill" style={{ width: `${(breakeven / total) * 100}%`, background: 'var(--text-faint)', borderRadius: 0 }} />
        <span
          className="bar-fill"
          style={{ width: `${(losses / total) * 100}%`, background: 'var(--red)' }}
        />
      </div>
      <div className="row" style={{ marginTop: 7, fontSize: 11.5, gap: 12 }}>
        <span className="pos">{wins} ganadas</span>
        {breakeven > 0 && <span className="faint">{breakeven} en tablas</span>}
        <span className="neg">{losses} perdidas</span>
        <span className="spacer faint num">{percent((wins / total) * 100, 1).replace('+', '')} acierto</span>
      </div>
    </div>
  );
}
