import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Currency } from '../types';
import { type DayStat, monthGrid, sumDays } from '../lib/calc';
import { moneyShort, monthName, WEEKDAYS } from '../lib/format';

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

  const shift = (delta: number) => {
    const date = new Date(year, month + delta, 1);
    onMonthChange(date.getFullYear(), date.getMonth());
  };

  const today = new Date();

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

      <div className="calendar">
        {WEEKDAYS.map((day) => (
          <div className="cal-head" key={day}>
            {day}
          </div>
        ))}
        <div className="cal-head">Semana</div>

        {weeks.map((week, weekIndex) => {
          const weekTotal = sumDays(stats, week.filter((c) => c.inMonth).map((c) => c.day));
          return (
            <Week
              key={weekIndex}
              index={weekIndex}
              week={week}
              stats={stats}
              currency={currency}
              onSelectDay={onSelectDay}
              total={weekTotal}
            />
          );
        })}
      </div>
    </div>
  );
}

function Week({
  week,
  index,
  stats,
  currency,
  onSelectDay,
  total,
}: {
  week: ReturnType<typeof monthGrid>;
  index: number;
  stats: Map<string, DayStat>;
  currency: Currency;
  onSelectDay: (day: string) => void;
  total: { pnl: number; trades: number; green: number; red: number };
}) {
  return (
    <>
      {week.map((cell) => {
        const stat = stats.get(cell.day);
        const classes = ['cal-cell'];
        if (!cell.inMonth) classes.push('out');
        if (cell.isToday) classes.push('today');
        if (stat) classes.push(stat.pnl > 0 ? 'win' : stat.pnl < 0 ? 'loss' : 'flat');

        return (
          <button
            key={cell.day}
            className={classes.join(' ')}
            onClick={() => onSelectDay(cell.day)}
            title={stat ? `${stat.trades} operaciones` : 'Sin operaciones'}
          >
            <span className="cal-day">{cell.date.getDate()}</span>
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
          </button>
        );
      })}

      <div className="cal-week">
        <span className="cal-week-label">Sem {index + 1}</span>
        {total.trades > 0 ? (
          <>
            <span className={total.pnl >= 0 ? 'cal-week-money pos' : 'cal-week-money neg'}>
              {moneyShort(total.pnl, currency)}
            </span>
            <span className="cal-week-sub">{total.trades} ops</span>
            <span className="cal-week-sub">
              {total.green} días verdes · {total.red} rojos
            </span>
          </>
        ) : (
          <span className="cal-week-sub">—</span>
        )}
      </div>
    </>
  );
}
