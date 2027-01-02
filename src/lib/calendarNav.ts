/** Conserva el dia del mes al cambiar de mes; si no existe, usa el ultimo dia. */
export function equivalentDay(dayKey: string, year: number, month: number) {
  const requested = Number(dayKey.slice(8));
  const last = new Date(year, month + 1, 0).getDate();
  const day = Math.min(Math.max(requested || 1, 1), last);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Mueve el dia activo dentro del mes. Devuelve null si la tecla no navega. */
export function moveMonthDay(monthDays: string[], activeDay: string, key: string, year: number, month: number) {
  const index = monthDays.indexOf(activeDay);
  if (index < 0 || monthDays.length === 0) return null;
  if (key === 'ArrowRight') return monthDays[Math.min(monthDays.length - 1, index + 1)];
  if (key === 'ArrowLeft') return monthDays[Math.max(0, index - 1)];
  if (key === 'ArrowDown') return monthDays[Math.min(monthDays.length - 1, index + 7)];
  if (key === 'ArrowUp') return monthDays[Math.max(0, index - 7)];
  if (key === 'Home' || key === 'End') {
    const date = new Date(year, month, Number(activeDay.slice(8)));
    const weekday = (date.getDay() + 6) % 7;
    if (key === 'Home') return monthDays[Math.max(0, index - weekday)];
    return monthDays[Math.min(monthDays.length - 1, index + (6 - weekday))];
  }
  return null;
}
