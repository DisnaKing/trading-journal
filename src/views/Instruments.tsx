import { useState } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { Instrument, InstrumentKind, PnlMode } from '../types';
import { useStore } from '../store';
import { storage } from '../lib/storage';
import { Empty, Field, Modal, NumberInput, useNumberValidity } from '../components/ui';

const KINDS: { value: InstrumentKind; label: string }[] = [
  { value: 'future', label: 'Futuro' },
  { value: 'forex', label: 'Forex' },
  { value: 'metal', label: 'Metal' },
  { value: 'other', label: 'Otro' },
];

export function Instruments() {
  const instruments = useStore((s) => s.db.instruments);
  const addInstrument = useStore((s) => s.addInstrument);
  const updateInstrument = useStore((s) => s.updateInstrument);
  const deleteInstrument = useStore((s) => s.deleteInstrument);
  const recalcAuto = useStore((s) => s.recalcAuto);
  const [editing, setEditing] = useState<Instrument | 'new' | null>(null);

  const sorted = [...instruments].sort((a, b) => a.symbol.localeCompare(b.symbol));

  return (
    <div className="page">
      <div className="toolbar">
        <span className="faint" style={{ fontSize: 12.5 }}>
          {instruments.length} instrumento{instruments.length === 1 ? '' : 's'} · el multiplicador convierte puntos o
          pips en dinero
        </span>
        <button
          className="btn spacer"
          onClick={async () => {
            const ok = await storage.confirm({
              title: 'Recalcular operaciones',
              message: '¿Recalcular resultado y riesgo de las operaciones automáticas?',
              detail:
                'Solo se tocan las operaciones cuyo resultado o riesgo se calcularon con el catálogo. Las que escribiste a mano se conservan.',
              confirmLabel: 'Recalcular',
            });
            if (!ok) return;
            recalcAuto();
          }}
        >
          <RefreshCw size={14} /> Recalcular automáticas
        </button>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus size={14} /> Nuevo instrumento
        </button>
      </div>

      {instruments.length === 0 ? (
        <Empty
          icon={<Plus size={22} />}
          title="Catálogo vacío"
          text="Añade NQ, ES, EURUSD… con su valor por punto o pip para que el resultado y el riesgo salgan bien."
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={14} /> Añadir el primero
            </button>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Catálogo de instrumentos</caption>
            <thead>
              <tr>
                <th scope="col">Símbolo</th>
                <th scope="col">Nombre</th>
                <th scope="col">Tipo</th>
                <th scope="col" className="right">Tick</th>
                <th scope="col" className="right">Valor por punto</th>
                <th scope="col">Cantidad</th>
                <th scope="col">Cálculo</th>
                <th scope="col">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((item) => (
                <tr key={item.id}>
                  <td>
                    <span className="sym">{item.symbol}</span>
                  </td>
                  <td className="dim">{item.name}</td>
                  <td>{KINDS.find((k) => k.value === item.kind)?.label ?? item.kind}</td>
                  <td className="right num">{item.tickSize}</td>
                  <td className="right num">{item.pointValue}</td>
                  <td className="dim">{item.quantityUnit}</td>
                  <td className="dim" style={{ fontSize: 12 }}>
                    {item.pnlMode === 'divide-by-price' ? 'Dividir por el precio' : 'Fijo'}
                  </td>
                  <td>
                    <div className="actions">
                      <button className="btn btn-ghost btn-icon" onClick={() => setEditing(item)} aria-label={`Editar ${item.symbol}`} title={`Editar ${item.symbol}`}>
                        <Pencil size={13} />
                      </button>
                      <button
                        className="btn btn-ghost btn-icon"
                        aria-label={`Eliminar ${item.symbol}`}
                        title={`Eliminar ${item.symbol}`}
                        onClick={async () => {
                          const ok = await storage.confirm({
                            message: `¿Quitar ${item.symbol} del catálogo?`,
                            detail: 'Las operaciones ya guardadas no se modifican.',
                          });
                          if (ok) deleteInstrument(item.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <InstrumentForm
          instrument={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={(data) => {
            if (editing === 'new') addInstrument(data);
            else updateInstrument(editing.id, data);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function InstrumentForm({
  instrument,
  onSave,
  onClose,
}: {
  instrument?: Instrument;
  onSave: (data: Omit<Instrument, 'id'>) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Omit<Instrument, 'id'>>(() => ({
    symbol: instrument?.symbol ?? '',
    name: instrument?.name ?? '',
    kind: instrument?.kind ?? 'future',
    tickSize: instrument?.tickSize ?? 0.25,
    pointValue: instrument?.pointValue ?? 1,
    pnlMode: instrument?.pnlMode ?? 'fixed',
    quantityUnit: instrument?.quantityUnit ?? 'contratos',
    aliases: instrument?.aliases ?? [],
  }));
  const { hasInvalid, Provider } = useNumberValidity();
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <Provider>
      <Modal
        title={instrument ? 'Editar instrumento' : 'Nuevo instrumento'}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button
              className="btn btn-primary"
              disabled={!form.symbol.trim() || hasInvalid || form.pointValue <= 0}
              onClick={() => onSave({ ...form, symbol: form.symbol.trim().toUpperCase() })}
            >
              Guardar
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Símbolo">
            <input className="input" data-autofocus value={form.symbol} onChange={(e) => set('symbol', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Nombre">
            <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Tipo">
            <select className="select" value={form.kind} onChange={(e) => set('kind', e.target.value as InstrumentKind)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unidad de cantidad">
            <input className="input" value={form.quantityUnit} onChange={(e) => set('quantityUnit', e.target.value)} />
          </Field>
          <Field label="Tamaño del tick" hint="Mínimo movimiento de precio">
            <NumberInput kind="price" value={form.tickSize} onChange={(v) => set('tickSize', v ?? 0)} />
          </Field>
          <Field label="Valor por punto" hint="Dinero por 1.0 de precio y 1 de cantidad">
            <NumberInput kind="amount" value={form.pointValue} onChange={(v) => set('pointValue', v ?? 0)} />
          </Field>
          <Field label="Modo de cálculo">
            <select className="select" value={form.pnlMode} onChange={(e) => set('pnlMode', e.target.value as PnlMode)}>
              <option value="fixed">Fijo (futuros, EURUSD, oro)</option>
              <option value="divide-by-price">Dividir por el precio (USDJPY, USDCAD…)</option>
            </select>
          </Field>
          <Field label="Alias" hint="Separados por coma: NQ1!, CME_MINI:NQ1!">
            <input
              className="input"
              value={form.aliases.join(', ')}
              onChange={(e) =>
                set(
                  'aliases',
                  e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              }
            />
          </Field>
        </div>
      </Modal>
    </Provider>
  );
}
