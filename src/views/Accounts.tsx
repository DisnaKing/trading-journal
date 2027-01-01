import { useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import type { Account, AccountKind, Currency, DrawdownMode } from '../types';
import { useStore } from '../store';
import { computeMetrics } from '../lib/calc';
import { fundedStatus } from '../lib/funded';
import { money, percent, ratio } from '../lib/format';
import { storage } from '../lib/storage';
import { Empty, Field, Modal, NumberInput, useNumberValidity } from '../components/ui';

// Acentos vibrantes, que es lo que se ve sobre fondo negro.
const COLORS = ['#3d9bff', '#39ff14', '#ff6b6b', '#ffc14d', '#bf00ff', '#00e5ff', '#ff5ec4', '#ffd700'];

const KINDS: { value: AccountKind; label: string }[] = [
  { value: 'real', label: 'Real' },
  { value: 'demo', label: 'Demo' },
  { value: 'fondeo', label: 'Fondeo' },
];

const KIND_BADGE: Record<AccountKind, string> = {
  real: 'badge green',
  demo: 'badge',
  fondeo: 'badge sky',
};

export function Accounts() {
  const accounts = useStore((s) => s.db.accounts);
  const trades = useStore((s) => s.db.trades);
  const addAccount = useStore((s) => s.addAccount);
  const updateAccount = useStore((s) => s.updateAccount);
  const deleteAccount = useStore((s) => s.deleteAccount);
  const setActiveAccount = useStore((s) => s.setActiveAccount);
  const go = useStore((s) => s.go);

  const [editing, setEditing] = useState<Account | 'new' | null>(null);

  const visible = [...accounts].sort((a, b) => Number(a.archived) - Number(b.archived));

  return (
    <div className="page">
      <div className="toolbar">
        <span className="faint" style={{ fontSize: 12.5 }}>
          {accounts.length} cuenta{accounts.length === 1 ? '' : 's'} ·{' '}
          {accounts.filter((a) => !a.archived).length} activas
        </span>
        <button className="btn btn-primary spacer" onClick={() => setEditing('new')}>
          <Plus size={14} /> Nueva cuenta
        </button>
      </div>

      {accounts.length === 0 ? (
        <Empty
          icon={<Wallet size={22} />}
          title="Todavía no hay cuentas"
          text="Crea una cuenta por cada broker o fondeo que uses. Cada una lleva su propio capital, sus operaciones y sus estadísticas."
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={14} /> Crear la primera
            </button>
          }
        />
      ) : (
        <div className="account-grid">
          {visible.map((account) => {
            const accountTrades = trades.filter((t) => t.accountId === account.id);
            const metrics = computeMetrics(accountTrades, account.initialBalance);
            return (
              <div
                key={account.id}
                className={account.archived ? 'account-card archived' : 'account-card'}
                style={{ ['--acc-color' as string]: account.color }}
              >
                <div className="row">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 7 }}>
                      <span className="dot" style={{ background: account.color }} />
                      <strong style={{ fontSize: 15 }}>{account.name}</strong>
                      <span className={KIND_BADGE[account.kind]}>
                        {KINDS.find((k) => k.value === account.kind)?.label}
                      </span>
                    </div>
                    <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {account.broker || 'Sin broker'} · {account.currency}
                    </div>
                  </div>
                  <div className="row spacer" style={{ gap: 2 }}>
                    <button className="btn btn-ghost btn-icon" onClick={() => setEditing(account)} title="Editar">
                      <Pencil size={14} />
                    </button>
                    <button
                      className="btn btn-ghost btn-icon"
                      title={account.archived ? 'Reactivar' : 'Archivar'}
                      onClick={() => updateAccount(account.id, { archived: !account.archived })}
                    >
                      {account.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                    </button>
                    <button
                      className="btn btn-ghost btn-icon"
                      title="Eliminar"
                      onClick={async () => {
                        const ok = await storage.confirm({
                          message: `¿Eliminar la cuenta "${account.name}"?`,
                          detail: `Se borrarán también sus ${accountTrades.length} operaciones. No se puede deshacer.`,
                        });
                        if (ok) deleteAccount(account.id);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="row" style={{ alignItems: 'flex-end', gap: 14 }}>
                  <div>
                    <div className="faint" style={{ fontSize: 11 }}>
                      Balance
                    </div>
                    <div className="num" style={{ fontSize: 22, fontWeight: 680, letterSpacing: '-0.02em' }}>
                      {money(metrics.balance, account.currency)}
                    </div>
                  </div>
                  <div className="spacer" style={{ textAlign: 'right' }}>
                    <div className={`num ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 650 }}>
                      {metrics.netPnl > 0 ? '+' : ''}
                      {money(metrics.netPnl, account.currency)}
                    </div>
                    <div className={`num ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 11.5 }}>
                      {percent(metrics.pctPnl)}
                    </div>
                  </div>
                </div>

                {account.kind === 'fondeo' && (
                  <FundedProgress account={account} trades={accountTrades} />
                )}

                <div className="mini-stats">
                  <div className="mini-stat">
                    <span className="k">Operaciones</span>
                    <span className="v">{metrics.total}</span>
                  </div>
                  <div className="mini-stat">
                    <span className="k">Acierto</span>
                    <span className="v">{metrics.total ? `${metrics.winRate.toFixed(0)} %` : '—'}</span>
                  </div>
                  <div className="mini-stat">
                    <span className="k">Factor</span>
                    <span className="v">{metrics.total ? ratio(metrics.profitFactor) : '—'}</span>
                  </div>
                </div>

                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setActiveAccount(account.id);
                    go({ name: 'dashboard' });
                  }}
                >
                  Ver resumen de esta cuenta
                </button>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <AccountForm
          account={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={(data) => {
            if (editing === 'new') addAccount(data);
            else updateAccount(editing.id, data);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function FundedProgress({ account, trades }: { account: Account; trades: import('../types').Trade[] }) {
  const status = fundedStatus(account, trades);
  if (!status.profitTarget && !status.maxDrawdown && !status.dailyLossLimit && !status.minDays) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {status.profitTarget ? (
        <div>
          <div className="row" style={{ fontSize: 11 }}>
            <span className="faint">Objetivo</span>
            <span className="spacer num">
              {money(Math.max(0, status.profit), account.currency, 0)} / {money(status.profitTarget, account.currency, 0)}
            </span>
          </div>
          <div className="bar-track" style={{ marginTop: 3 }}>
            <span
              className="bar-fill"
              style={{
                width: `${Math.min(100, Math.max(0, (status.profit / status.profitTarget) * 100))}%`,
                background: 'var(--green)',
              }}
            />
          </div>
        </div>
      ) : null}

      {status.maxDrawdown ? (
        <div>
          <div className="row" style={{ fontSize: 11 }}>
            <span className="faint">
              Pérdida máxima {status.drawdownMode === 'trailing' ? 'trailing' : 'estática'}
            </span>
            <span className="spacer num">
              {money(status.drawdown, account.currency, 0)} / {money(status.maxDrawdown, account.currency, 0)}
            </span>
          </div>
          <div className="bar-track" style={{ marginTop: 3 }}>
            <span
              className="bar-fill"
              style={{
                width: `${Math.min(100, (status.drawdown / status.maxDrawdown) * 100)}%`,
                background: status.drawdown / status.maxDrawdown > 0.7 ? 'var(--red)' : 'var(--amber)',
              }}
            />
          </div>
        </div>
      ) : null}

      {status.dailyLossLimit ? (
        <div>
          <div className="row" style={{ fontSize: 11 }}>
            <span className="faint">Pérdida diaria</span>
            <span className={`spacer num ${status.dailyPnl < 0 ? 'neg' : ''}`}>
              {money(status.dailyPnl < 0 ? -status.dailyPnl : 0, account.currency, 0)} / {money(status.dailyLossLimit, account.currency, 0)}
            </span>
          </div>
        </div>
      ) : null}

      {status.minDays ? (
        <div className="row" style={{ fontSize: 11 }}>
          <span className="faint">Días mínimos</span>
          <span className="spacer num">
            {status.tradingDays} / {status.minDays}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function AccountForm({
  account,
  onSave,
  onClose,
}: {
  account?: Account;
  onSave: (data: Omit<Account, 'id' | 'createdAt'>) => void;
  onClose: () => void;
}) {
  // El filtrado va fuera del selector: si el selector devolviera un array
  // nuevo en cada lectura, React se quedaría repintando sin parar.
  const allStrategies = useStore((s) => s.db.strategies);
  const strategies = allStrategies.filter((st) => !st.archived);

  const [form, setForm] = useState<Omit<Account, 'id' | 'createdAt'>>(() => ({
    name: account?.name ?? '',
    broker: account?.broker ?? '',
    currency: account?.currency ?? 'EUR',
    initialBalance: account?.initialBalance ?? 10000,
    kind: account?.kind ?? 'real',
    color: account?.color ?? COLORS[0],
    strategyId: account?.strategyId ?? null,
    profitTarget: account?.profitTarget ?? null,
    maxDrawdown: account?.maxDrawdown ?? null,
    dailyLossLimit: account?.dailyLossLimit ?? null,
    drawdownMode: account?.drawdownMode ?? (account?.kind === 'fondeo' ? 'static' : null),
    minDays: account?.minDays ?? null,
    notes: account?.notes ?? '',
    archived: account?.archived ?? false,
  }));

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const { hasInvalid, Provider } = useNumberValidity();

  return (
    <Provider>
      <Modal
        title={account ? 'Editar cuenta' : 'Nueva cuenta'}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn btn-primary" onClick={() => onSave(form)} disabled={!form.name.trim() || hasInvalid}>
              {account ? 'Guardar' : 'Crear cuenta'}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Nombre">
            <input
              className="input"
              autoFocus
              placeholder="Cuenta principal"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
            />
          </Field>
          <Field label="Broker">
            <input
              className="input"
              placeholder="IBKR, Darwinex, FTMO…"
              value={form.broker}
              onChange={(e) => set('broker', e.target.value)}
            />
          </Field>
          <Field label="Tipo">
            <select className="select" value={form.kind} onChange={(e) => set('kind', e.target.value as AccountKind)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Moneda">
            <select
              className="select"
              value={form.currency}
              onChange={(e) => set('currency', e.target.value as Currency)}
            >
              <option value="EUR">Euro (€)</option>
              <option value="USD">Dólar ($)</option>
              <option value="GBP">Libra (£)</option>
            </select>
          </Field>
          <Field label="Capital inicial" hint="Base para calcular los porcentajes">
            <NumberInput kind="amount" value={form.initialBalance} onChange={(v) => set('initialBalance', v ?? 0)} />
          </Field>
          <Field
            label="Estrategia por defecto"
            hint={
              strategies.length
                ? 'Se propone al registrar una operación; en cada trade puedes elegir otra'
                : 'Defínelas en la sección Estrategias'
            }
          >
            <select
              className="select"
              value={form.strategyId ?? ''}
              onChange={(e) => set('strategyId', e.target.value || null)}
              disabled={strategies.length === 0}
            >
              <option value="">Sin estrategia</option>
              {strategies.map((strategy) => (
                <option key={strategy.id} value={strategy.id}>
                  {strategy.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Color">
            <div className="row wrap" style={{ gap: 6 }}>
              {COLORS.map((color) => (
                <button
                  key={color}
                  onClick={() => set('color', color)}
                  style={{
                    width: 24,
                    height: 24,
                    background: color,
                    border: form.color === color ? '2px solid var(--text)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                  aria-label={color}
                />
              ))}
            </div>
          </Field>
        </div>

        {form.kind === 'fondeo' && (
          <div className="form-grid">
            <Field label="Objetivo de beneficio" hint="Opcional">
              <NumberInput kind="amount" value={form.profitTarget ?? null} onChange={(v) => set('profitTarget', v)} />
            </Field>
            <Field label="Pérdida máxima permitida" hint="Opcional">
              <NumberInput kind="amount" value={form.maxDrawdown ?? null} onChange={(v) => set('maxDrawdown', v)} />
            </Field>
            <Field label="Tipo de pérdida máxima">
              <select
                className="select"
                value={form.drawdownMode ?? 'static'}
                onChange={(e) => set('drawdownMode', e.target.value as DrawdownMode)}
              >
                <option value="static">Estática (desde el capital inicial)</option>
                <option value="trailing">Trailing (desde el máximo de equity)</option>
              </select>
            </Field>
            <Field label="Pérdida máxima diaria" hint="En dinero. Aparece en la jornada de hoy">
              <NumberInput kind="amount" value={form.dailyLossLimit ?? null} onChange={(v) => set('dailyLossLimit', v)} />
            </Field>
            <Field label="Días mínimos" hint="Días con al menos una operación cerrada">
              <NumberInput kind="amount" value={form.minDays ?? null} onChange={(v) => set('minDays', v)} />
            </Field>
          </div>
        )}

        <Field label="Notas">
          <textarea
            className="textarea"
            style={{ minHeight: 62 }}
            placeholder="Reglas de la cuenta, límites diarios…"
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
          />
        </Field>
      </Modal>
    </Provider>
  );
}
