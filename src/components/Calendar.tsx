import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Currency } from '../types';
import { type DayStat, monthGrid, sumDays } from '../lib/calc';
import { longDate, money, moneyShort, monthName, percent, WEEKDAYS } from '../lib/format';

function dayDescription(day: string, year: number, stat: DayStat | undefined, currency: Currency, inMonth: boolean) {
  const result = stat
    ? `${stat.pnl > 0 ? 'ganancia' : stat.pnl < 0 ? 'pérdida' : 'sin cambio'} ${money(stat.pnl, currency)}, ${percent(stat.pct)}, ${stat.trades} ${stat.trades === 1 ? 'operación' : 'operaciones'}`
    : 'sin operaciones';
  return `${longDate(day)} de ${year}, ${result}${inMonth ? '' : ', fuera de este mes'}`;
}

function DayFace({
  day,
  stat,
  currency,
  description,
}: {
  day: number;
  stat: DayStat | undefined;
  currency: Currency;
  description: string;
}) {
  return (
    <>
      <span className="cal-day">{day}</span>
      {stat ? (
        <>
          <span className="cal-money">{moneyShort(stat.pnl, currency)}</span>
          <span className="cal-pct">
            {stat.pct > 0 ? '+' : ''}
            {stat.pct.toFixed(2).replace('.', ',')} %
          </span>
          <span className="cal-trades">
            {stat.trades} op{stat.trades === 1 ? '' : 's'}
          </span>
        </>
      ) : null}
      <span className="sr-only">{description}</span>
    </>
  );
}

/**
 * Calendario mensual: verde si el dia fue rentable, rojo si no.
 * Cada celda muestra el resultado en dinero y en porcentaje sobre el
 * balance con el que se abrio la jornada.
 */
export function Calendar({
  year,
  month,
  stats,
  currency,
  onSelectDay,
  onMonthChange,
}: {
  year: number;
  month: number;
  stats: Map<string, DayStat>;
  currency: Currency;
  onSelectDay: (day: string) => void;
  onMonthChange: (year: number, month: number) => void;
}) {
  const cells = monthGrid(year, month);
  // La rejilla trae siempre 6 semanas; las que no tocan el mes no se pintan.
  const weeks = Array.from({ length: 6 }, (_, i) => cells.slice(i * 7, i * 7 + 7)).filter((week) =>
    week.some((cell) => cell.inMonth)
  );

  const monthDays = cells.filter((c) => c.inMonth).map((c) => c.day);
  const monthTotal = sumDays(stats, monthDays);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const [activeDay, setActiveDay] = useState(() => (monthDays.includes(todayKey) ? todayKey : monthDays[0]));
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef(false);

  useEffect(() => {
    if (!monthDays.includes(activeDay)) {
      setActiveDay(monthDays.includes(todayKey) ? todayKey : monthDays[0]);
    }
  }, [activeDay, monthDays, todayKey]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${activeDay}"]`)?.focus();
  }, [activeDay, year, month]);

  const shift = (delta: number) => {
    const date = new Date(year, month + delta, 1);
    pendingFocus.current = true;
    onMonthChange(date.getFullYear(), date.getMonth());
  };

  const moveActive = (next: string | undefined) => {
    if (!next) return;
    pendingFocus.current = true;
    setActiveDay(next);
    onSelectDay(next);
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = monthDays.indexOf(activeDay);
    if (index < 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveActive(monthDays[Math.min(monthDays.length - 1, index + 1)]);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveActive(monthDays[Math.max(0, index - 1)]);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(monthDays[Math.min(monthDays.length - 1, index + 7)]);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(monthDays[Math.max(0, index - 7)]);
    } else if (event.key === 'Home') {
      event.preventDefault();
      const date = new Date(year, month, Number(activeDay.slice(8)));
      const weekday = (date.getDay() + 6) % 7;
      moveActive(monthDays[Math.max(0, index - weekday)]);
    } else if (event.key === 'End') {
      event.preventDefault();
      const date = new Date(year, month, Number(activeDay.slice(8)));
      const weekday = (date.getDay() + 6) % 7;
      moveActive(monthDays[Math.min(monthDays.length - 1, index + (6 - weekday))]);
    } else if (event.key === 'PageUp') {
      event.preventDefault();
      shift(-1);
    } else if (event.key === 'PageDown') {
      event.preventDefault();
      shift(1);
    }
  };

  const visibleWeeks = useMemo(() => weeks, [weeks]);

  return (
    <div className="card">
      <div className="card-head">
        <h2>Calendario</h2>
        <div className="month-nav spacer">
          <button className="btn btn-ghost btn-icon" onClick={() => shift(-1)} aria-label="Mes anterior" title="Mes anterior">
            <ChevronLeft size={16} />
          </button>
          <span className="month-title">
            {monthName(month)} {year}
          </span>
          <button className="btn btn-ghost btn-icon" onClick={() => shift(1)} aria-label="Mes siguiente" title="Mes siguiente">
            <ChevronRight size={16} />
          </button>
          <button
            className="btn btn-sm"
            onClick={() => onMonthChange(today.getFullYear(), today.getMonth())}
            style={{ marginLeft: 6 }}
          >
            Hoy
          </button>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12, gap: 16, fontSize: 12.5 }}>
        <span className="faint">Resultado del mes</span>
        <strong className={monthTotal.pnl >= 0 ? 'pos num' : 'neg num'} style={{ fontSize: 15 }}>
          {moneyShort(monthTotal.pnl, currency)}
        </strong>
        <span className="faint num">
          {monthTotal.trades} operaciones · {monthTotal.green} días verdes · {monthTotal.red} rojos
        </span>
      </div>

      <div
        className="calendar"
        role="grid"
        aria-label={`Calendario de ${monthName(month)} ${year}`}
        ref={gridRef}
        onKeyDown={onGridKey}
      >
        <div role="row" className="cal-row">
          {WEEKDAYS.map((day) => (
            <div className="cal-head" role="columnheader" key={day}>
              {day}
            </div>
          ))}
          <div className="cal-head" role="columnheader">
            Semana
          </div>
        </div>

        {visibleWeeks.map((week, weekIndex) => {
          const weekTotal = sumDays(stats, week.filter((c) => c.inMonth).map((c) => c.day));
          return (
            <div role="row" className="cal-row" key={weekIndex}>
              {week.map((cell) => {
                const stat = stats.get(cell.day);
                const classes = ['cal-cell'];
                if (!cell.inMonth) classes.push('out');
                if (cell.isToday) classes.push('today');
                if (stat) classes.push(stat.pnl > 0 ? 'win' : stat.pnl < 0 ? 'loss' : 'flat');
                const description = dayDescription(cell.day, cell.date.getFullYear(), stat, currency, cell.inMonth);

                if (!cell.inMonth) {
                  return (
                    <div key={cell.day} role="gridcell" className={classes.join(' ')} aria-disabled="true">
                      <DayFace day={cell.date.getDate()} stat={stat} currency={currency} description={description} />
                    </div>
                  );
                }

                return (
                  <button
                    key={cell.day}
                    type="button"
                    role="gridcell"
                    data-day={cell.day}
                    tabIndex={cell.day === activeDay ? 0 : -1}
                    className={classes.join(' ')}
                    onClick={() => {
                      setActiveDay(cell.day);
                      onSelectDay(cell.day);
                    }}
                  >
                    <DayFace day={cell.date.getDate()} stat={stat} currency={currency} description={description} />
                  </button>
                );
              })}

              <div className="cal-week" role="gridcell">
                <span className="cal-week-label">Sem {weekIndex + 1}</span>
                {weekTotal.trades > 0 ? (
                  <>
                    <span className={weekTotal.pnl >= 0 ? 'cal-week-money pos' : 'cal-week-money neg'}>
                      {moneyShort(weekTotal.pnl, currency)}
                    </span>
                    <span className="cal-week-sub">{weekTotal.trades} ops</span>
                    <span className="cal-week-sub">
                      {weekTotal.green} días verdes · {weekTotal.red} rojos
                    </span>
                  </>
                ) : (
                  <span className="cal-week-sub">—</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
