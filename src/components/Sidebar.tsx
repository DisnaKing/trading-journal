import {
  ChartColumn,
  FlaskConical,
  LayoutDashboard,
  ListOrdered,
  NotebookPen,
  Settings as SettingsIcon,
  Target,
  TrendingUp,
  Wallet,
  Layers,
} from 'lucide-react';
import type { View } from '../store';
import { useStore } from '../store';

const ITEMS: { view: View['name']; label: string; icon: typeof Wallet; group: string }[] = [
  { view: 'dashboard', label: 'Resumen', icon: LayoutDashboard, group: 'Operativa' },
  { view: 'trades', label: 'Operaciones', icon: ListOrdered, group: 'Operativa' },
  { view: 'stats', label: 'Estadísticas', icon: ChartColumn, group: 'Operativa' },
  { view: 'accounts', label: 'Cuentas', icon: Wallet, group: 'Gestión' },
  { view: 'strategies', label: 'Estrategias', icon: Target, group: 'Gestión' },
  { view: 'instruments', label: 'Instrumentos', icon: Layers, group: 'Gestión' },
  { view: 'backtests', label: 'Backtesting', icon: FlaskConical, group: 'Gestión' },
  { view: 'journals', label: 'Diario', icon: NotebookPen, group: 'Gestión' },
  { view: 'settings', label: 'Ajustes', icon: SettingsIcon, group: 'Gestión' },
];

export function Sidebar() {
  const view = useStore((s) => s.view);
  const go = useStore((s) => s.go);
  const db = useStore((s) => s.db);
  const activeAccountId = useStore((s) => s.activeAccountId);

  const counts: Partial<Record<View['name'], number>> = {
    trades: db.trades.filter((t) =>
      t.backtestId ? false : activeAccountId ? t.accountId === activeAccountId : true
    ).length,
    accounts: db.accounts.length,
    strategies: db.strategies.length,
    instruments: db.instruments.length,
    backtests: db.backtests.length,
    journals: db.journals.length,
  };

  // La vista de detalle mantiene resaltada su seccion en el menu.
  const current: View['name'] =
    view.name === 'backtest' ? 'backtests' : view.name === 'journal' ? 'journals' : view.name === 'trade' ? 'trades' : view.name;

  let lastGroup = '';

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">
          <TrendingUp size={17} aria-hidden="true" />
        </span>
        <span>
          <span className="brand-name">Trading Journal</span>
          <br />
          <span className="brand-sub">Tu operativa, ordenada</span>
        </span>
      </div>

      <nav className="sidebar-nav" aria-label="Secciones">
        {ITEMS.map((item) => {
          const header = item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          const Icon = item.icon;
          const isCurrent = current === item.view;
          return (
            <div key={item.view}>
              {header && <div className="nav-label">{header}</div>}
              <button
                className={isCurrent ? 'nav-item active' : 'nav-item'}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => go({ name: item.view } as View)}
              >
                <Icon size={16} aria-hidden="true" />
                {item.label}
                {counts[item.view] !== undefined && (
                  <span className="count" aria-hidden="true">
                    {counts[item.view]}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        <span className="dot" style={{ background: 'var(--green)' }} />
        Guardado en tu equipo
      </div>
    </aside>
  );
}
