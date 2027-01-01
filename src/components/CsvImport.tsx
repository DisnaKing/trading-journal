import { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import type { Account, CsvField, CsvImportMode, CsvMapping } from '../types';
import { CSV_FIELDS, buildProposedTrades, parseCsv, proposedToDraft, suggestMapping } from '../lib/csv';
import { detectTradingViewFormat, importTradingViewCsv, type TradingViewFormat } from '../lib/tradingview';
import { money } from '../lib/format';
import { useStore } from '../store';
import { Field, Modal } from './ui';

const FORMAT_LABEL: Record<TradingViewFormat, string> = {
  'order-history': 'TradingView · historial de órdenes',
  'trade-list': 'TradingView · listado de operaciones',
  'balance-history': 'TradingView · historial de balance',
  'account-log': 'TradingView · registro de cuenta',
  unknown: 'Formato no reconocido',
};

export function CsvImport({
  accounts,
  defaultAccountId,
  onClose,
  onDone,
}: {
  accounts: Account[];
  defaultAccountId: string | null;
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const instruments = useStore((s) => s.db.instruments);
  const trades = useStore((s) => s.db.trades);
  const strategies = useStore((s) => s.db.strategies);
  const mappings = useStore((s) => s.db.csvMappings);
  const saveCsvMapping = useStore((s) => s.saveCsvMapping);
  const addTrades = useStore((s) => s.addTrades);

  const [text, setText] = useState('');
  const [balanceText, setBalanceText] = useState('');
  const [fileName, setFileName] = useState('');
  const [balanceName, setBalanceName] = useState('');
  const [accountId, setAccountId] = useState(defaultAccountId ?? accounts[0]?.id ?? '');
  const [preset, setPreset] = useState<'tradingview' | 'generic' | string>('tradingview');
  const [mode, setMode] = useState<CsvImportMode>('executions');
  const [filledStatus, setFilledStatus] = useState('Filled');
  const [quantityMode, setQuantityMode] = useState<'catalog' | 'units'>('catalog');
  const [columns, setColumns] = useState<Partial<Record<CsvField, string>>>({});
  const [mappingName, setMappingName] = useState('');
  const [saveName, setSaveName] = useState('');

  const parsed = useMemo(() => (text ? parseCsv(text) : null), [text]);
  const detected = parsed ? detectTradingViewFormat(parsed.headers) : null;
  const useTradingView = preset === 'tradingview' && detected && detected !== 'unknown';

  const applyHeaders = (headers: string[], mapping?: CsvMapping) => {
    if (mapping) {
      setColumns(mapping.columns);
      setMode(mapping.mode);
      setFilledStatus(mapping.filledStatus ?? '');
      setMappingName(mapping.name);
      return;
    }
    setColumns(suggestMapping(headers));
    const format = detectTradingViewFormat(headers);
    if (format === 'order-history') {
      setMode('executions');
      setFilledStatus('Filled');
    } else if (format === 'trade-list') {
      setMode('trades');
      setFilledStatus('');
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setText(content);
    setFileName(file.name);
    const next = parseCsv(content);
    const saved = mappings.find((m) => m.id === preset);
    applyHeaders(next.headers, saved);
  };

  const onBalanceFile = async (file: File | undefined) => {
    if (!file) return;
    setBalanceText(await file.text());
    setBalanceName(file.name);
  };

  const account = accounts.find((a) => a.id === accountId);
  const strategy = strategies.find((s) => s.id === account?.strategyId) ?? null;
  const currency = account?.currency ?? 'EUR';

  const preview = useMemo(() => {
    if (!parsed) return null;
    if (useTradingView) {
      return importTradingViewCsv({
        mainText: text,
        balanceText: balanceText || null,
        instruments,
        existing: trades,
        accountCurrency: currency,
      });
    }
    const generic = buildProposedTrades(
      parsed,
      { columns, mode, filledStatus: filledStatus.trim() || null },
      instruments,
      trades,
      quantityMode
    );
    return { ...generic, format: 'unknown' as const, warnings: [] as string[], pnlCurrency: currency };
  }, [parsed, useTradingView, text, balanceText, instruments, trades, currency, columns, mode, filledStatus, quantityMode]);

  const ready = preview?.trades.filter((t) => !t.duplicate) ?? [];
  const needsBalance =
    Boolean(useTradingView) && preview?.format === 'order-history' && currency !== 'USD' && !balanceText;

  return (
    <Modal
      wide
      title="Importar CSV"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready.length || !accountId || needsBalance}
            onClick={() => {
              addTrades(ready.map((item) => proposedToDraft(item, accountId, strategy)));
              onDone(ready.length);
            }}
          >
            Importar {ready.length} {ready.length === 1 ? 'operación' : 'operaciones'}
          </button>
        </>
      }
    >
      <p className="dim" style={{ fontSize: 13, marginTop: 0 }}>
        Con el preset de TradingView se reconoce el historial de órdenes y el listado de operaciones de Paper Trading.
        El historial de balance, si lo añades, cuadra el PnL realizado en la moneda de la cuenta. El registro de
        cuenta (Time, Text) no se importa solo.
      </p>

      <div className="form-grid">
        <Field label="Fichero CSV">
          <label className="btn" style={{ justifyContent: 'center' }}>
            <Upload size={14} /> {fileName || 'Elegir fichero'}
            <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
        </Field>
        <Field label="Historial de balance (opcional)" hint="Para guardar el PnL realizado en EUR">
          <label className="btn" style={{ justifyContent: 'center' }}>
            <Upload size={14} /> {balanceName || 'Añadir balance'}
            <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(e) => void onBalanceFile(e.target.files?.[0])} />
          </label>
        </Field>
        <Field label="Cuenta destino">
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.currency})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Plantilla">
          <select
            className="select"
            value={preset}
            onChange={(e) => {
              const value = e.target.value;
              setPreset(value);
              if (!parsed) return;
              const saved = mappings.find((m) => m.id === value);
              applyHeaders(parsed.headers, saved);
            }}
          >
            <option value="tradingview">TradingView (detectar formato)</option>
            <option value="generic">Mapeo manual</option>
            {mappings.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
        {!useTradingView && (
          <>
            <Field label="Tipo de fichero">
              <select className="select" value={mode} onChange={(e) => setMode(e.target.value as CsvImportMode)}>
                <option value="executions">Ejecuciones (se agrupan en operaciones)</option>
                <option value="trades">Operaciones ya cerradas (una fila = un trade)</option>
              </select>
            </Field>
            <Field label="Estado que cuenta como ejecutada" hint="Vacío = no filtrar por estado">
              <input className="input" value={filledStatus} onChange={(e) => setFilledStatus(e.target.value)} />
            </Field>
            <Field label="Cantidad del CSV" hint="Por defecto se deja en lotes o contratos del catálogo">
              <select
                className="select"
                value={quantityMode}
                onChange={(e) => setQuantityMode(e.target.value as 'catalog' | 'units')}
              >
                <option value="catalog">Lotes o contratos</option>
                <option value="units">Unidades (se pasan a lotes)</option>
              </select>
            </Field>
          </>
        )}
      </div>

      {detected && (
        <p className="faint" style={{ fontSize: 12.5 }}>
          Formato detectado: {FORMAT_LABEL[detected]}
        </p>
      )}

      {parsed && !useTradingView && (
        <div className="form-section">
          <span className="form-section-title">Mapeo de columnas</span>
          <p className="faint" style={{ fontSize: 12, marginTop: 0 }}>
            Encabezados detectados: {parsed.headers.join(' · ') || 'ninguno'}
          </p>
          <div className="form-grid">
            {CSV_FIELDS.map((field) => (
              <Field key={field.key} label={field.label} hint={field.hint}>
                <select
                  className="select"
                  value={columns[field.key] ?? ''}
                  onChange={(e) => setColumns((c) => ({ ...c, [field.key]: e.target.value || undefined }))}
                >
                  <option value="">— no usar —</option>
                  {parsed.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <input
              className="input"
              style={{ maxWidth: 240 }}
              placeholder="Nombre para guardar este mapeo"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
            />
            <button
              className="btn btn-sm"
              disabled={!saveName.trim()}
              onClick={() => {
                saveCsvMapping({
                  name: saveName.trim(),
                  columns,
                  mode,
                  filledStatus: filledStatus.trim() || null,
                  delimiter: 'auto',
                });
                setSaveName('');
              }}
            >
              Guardar mapeo
            </button>
            {mappingName && <span className="faint">Plantilla activa: {mappingName}</span>}
          </div>
        </div>
      )}

      {preview && (
        <div className="form-section">
          <span className="form-section-title">Vista previa</span>
          {preview.warnings.map((warning) => (
            <p key={warning} className="warn" style={{ fontSize: 12.5, margin: '0 0 6px' }}>
              {warning}
            </p>
          ))}
          <p className="dim" style={{ fontSize: 12.5 }}>
            {preview.trades.length} operaciones propuestas · {preview.trades.filter((t) => t.duplicate).length} duplicadas
            · {preview.skipped.length} filas omitidas
          </p>
          <div className="table-wrap" style={{ maxHeight: 280, overflow: 'auto' }}>
            <table className="table">
              <caption className="sr-only">Vista previa de la importación</caption>
              <thead>
                <tr>
                  <th scope="col">Símbolo</th>
                  <th scope="col">Dir.</th>
                  <th scope="col">Apertura</th>
                  <th scope="col" className="right">Cant.</th>
                  <th scope="col" className="right">Entrada</th>
                  <th scope="col" className="right">Salida</th>
                  <th scope="col" className="right">Resultado</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {preview.trades.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <span className="sym">{item.symbol}</span>
                    </td>
                    <td>{item.direction === 'long' ? 'Largo' : 'Corto'}</td>
                    <td className="dim">{item.openedAt.replace('T', ' ')}</td>
                    <td className="right num">{item.quantity}</td>
                    <td className="right num">{item.entryPrice}</td>
                    <td className="right num">{item.exitPrice ?? '—'}</td>
                    <td className={`right num ${item.pnl >= 0 ? 'pos' : 'neg'}`}>
                      {item.closedAt ? money(item.pnl, preview.pnlCurrency) : 'abierta'}
                    </td>
                    <td className="dim" style={{ fontSize: 12 }}>
                      {item.duplicate ? 'Duplicada' : item.closedAt ? 'Lista' : 'Abierta'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
