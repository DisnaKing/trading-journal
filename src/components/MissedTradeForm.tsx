import { useState } from 'react';
import type { Account, Direction, MarketSession, MissedOutcome, MissedTrade } from '../types';
import { nowLocalInput } from '../lib/id';
import { useStore } from '../store';
import { Field, Modal, NumberInput, Segmented, TagInput } from './ui';

export type MissedDraft = Omit<MissedTrade, 'id' | 'createdAt' | 'updatedAt'>;

const SESSIONS: { value: MarketSession; label: string }[] = [
  { value: 'asia', label: 'Asia' },
  { value: 'londres', label: 'Londres' },
  { value: 'ny', label: 'Nueva York' },
  { value: 'otra', label: 'Otra' },
];

function emptyDraft(accountId: string | null, strategyId: string | null): MissedDraft {
  return {
    accountId,
    symbol: '',
    direction: 'long',
    seenAt: nowLocalInput(),
    strategy: '',
    strategyId,
    session: 'londres',
    entryPrice: null,
    stopLoss: null,
    takeProfit: null,
    outcome: 'sin-definir',
    hypotheticalR: null,
    reason: '',
    notes: '',
    tags: [],
    images: [],
  };
}

export function MissedTradeForm({
  missed,
  accountId,
  accounts,
  onSave,
  onDelete,
  onClose,
}: {
  missed?: MissedTrade;
  accountId: string | null;
  accounts: Account[];
  onSave: (draft: MissedDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const strategies = useStore((s) => s.db.strategies);
  const initialAccount = accounts.find((a) => a.id === accountId);
  const [draft, setDraft] = useState<MissedDraft>(() =>
    missed ? { ...missed } : emptyDraft(accountId, initialAccount?.strategyId ?? null)
  );
  const set = <K extends keyof MissedDraft>(key: K, value: MissedDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const strategy = strategies.find((s) => s.id === draft.strategyId) ?? null;
  const valid = draft.symbol.trim().length > 0 && Boolean(draft.seenAt);

  return (
    <Modal
      wide
      title={missed ? 'Editar setup no tomado' : 'Setup visto y no tomado'}
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <button className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={onDelete}>
              Eliminar
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn btn-primary"
            disabled={!valid}
            onClick={() =>
              onSave({
                ...draft,
                symbol: draft.symbol.trim().toUpperCase(),
                strategy: strategy ? strategy.name : draft.strategy.trim(),
                strategyId: strategy?.id ?? null,
              })
            }
          >
            Guardar
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Símbolo">
          <input className="input" data-autofocus value={draft.symbol} onChange={(e) => set('symbol', e.target.value.toUpperCase())} />
        </Field>
        <Field label="Dirección">
          <Segmented<Direction>
            value={draft.direction}
            onChange={(value) => set('direction', value)}
            options={[
              { value: 'long', label: 'Largo', className: 'long' },
              { value: 'short', label: 'Corto', className: 'short' },
            ]}
          />
        </Field>
        <Field label="Cuándo lo viste">
          <input className="input" type="datetime-local" value={draft.seenAt} onChange={(e) => set('seenAt', e.target.value)} />
        </Field>
        <Field label="Sesión">
          <select className="select" value={draft.session} onChange={(e) => set('session', e.target.value as MarketSession)}>
            {SESSIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        {accounts.length > 1 && (
          <Field label="Cuenta">
            <select className="select" value={draft.accountId ?? ''} onChange={(e) => set('accountId', e.target.value || null)}>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Estrategia">
          <select
            className="select"
            value={draft.strategyId ?? ''}
            onChange={(e) => {
              const id = e.target.value || null;
              const chosen = strategies.find((s) => s.id === id);
              setDraft((d) => ({ ...d, strategyId: id, strategy: chosen?.name ?? '' }));
            }}
          >
            <option value="">Sin estrategia definida</option>
            {strategies
              .filter((s) => !s.archived || s.id === draft.strategyId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Entrada hipotética">
          <NumberInput kind="price" value={draft.entryPrice} onChange={(v) => set('entryPrice', v)} />
        </Field>
        <Field label="Stop">
          <NumberInput kind="price" value={draft.stopLoss} onChange={(v) => set('stopLoss', v)} />
        </Field>
        <Field label="Objetivo">
          <NumberInput kind="price" value={draft.takeProfit} onChange={(v) => set('takeProfit', v)} />
        </Field>
        <Field label="Qué habría pasado">
          <select className="select" value={draft.outcome} onChange={(e) => set('outcome', e.target.value as MissedOutcome)}>
            <option value="sin-definir">Sin definir</option>
            <option value="objetivo">Habría llegado al objetivo</option>
            <option value="stop">Habría saltado el stop</option>
            <option value="otro">Otro desenlace</option>
          </select>
        </Field>
        <Field label="R hipotética" hint="Opcional; si falta y hay objetivo/stop se estima">
          <NumberInput kind="amount" value={draft.hypotheticalR} onChange={(v) => set('hypotheticalR', v)} />
        </Field>
      </div>
      <Field label="Por qué no la tomaste">
        <input className="input" value={draft.reason} onChange={(e) => set('reason', e.target.value)} placeholder="Duda, fuera de horario, ya en pérdida…" />
      </Field>
      <Field label="Notas">
        <textarea className="textarea" value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
      </Field>
      <Field label="Etiquetas">
        <TagInput tags={draft.tags} onChange={(tags) => set('tags', tags)} />
      </Field>
    </Modal>
  );
}
