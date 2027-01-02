import { ArrowLeft, NotebookPen, Pin, Trash2 } from 'lucide-react';
import type { Currency } from '../types';
import { useStore } from '../store';
import { BlockEditor } from '../components/BlockEditor';
import { Empty, MoodPicker, TagInput } from '../components/ui';
import { storage } from '../lib/storage';
import { dateTime } from '../lib/format';

export function JournalEditor({ id, currency }: { id: string; currency: Currency }) {
  const journal = useStore((s) => s.db.journals.find((j) => j.id === id));
  const journals = useStore((s) => s.db.journals);
  const trades = useStore((s) => s.db.trades);
  const accounts = useStore((s) => s.db.accounts);
  const updateJournal = useStore((s) => s.updateJournal);
  const deleteJournal = useStore((s) => s.deleteJournal);
  const go = useStore((s) => s.go);

  if (!journal) {
    return (
      <div className="page">
        <Empty
          icon={<NotebookPen size={20} />}
          title="Entrada no encontrada"
          text="Puede que la hayas eliminado."
          action={
            <button className="btn" onClick={() => go({ name: 'journals' })}>
              Volver al diario
            </button>
          }
        />
      </div>
    );
  }

  const suggestions = [...new Set(journals.flatMap((j) => j.tags))].filter((t) => !journal.tags.includes(t));

  return (
    <div className="page">
      <div className="toolbar">
        <button className="btn btn-ghost btn-sm" onClick={() => go({ name: 'journals' })}>
          <ArrowLeft size={14} /> Diario
        </button>
        <span className="faint spacer" style={{ fontSize: 11.5 }}>
          Guardado automáticamente · última edición {dateTime(journal.updatedAt)}
        </span>
        <button
          className="btn btn-sm"
          style={{ color: journal.pinned ? 'var(--amber)' : undefined }}
          onClick={() => updateJournal(journal.id, { pinned: !journal.pinned })}
        >
          <Pin size={13} fill={journal.pinned ? 'currentColor' : 'none'} />
          {journal.pinned ? 'Destacada' : 'Destacar'}
        </button>
        <button
          className="btn btn-danger btn-sm"
          onClick={async () => {
            const ok = await storage.confirm({
              message: '¿Eliminar esta entrada?',
              detail: 'Se perderá el texto y los pies de foto. No se puede deshacer.',
            });
            if (ok) {
              deleteJournal(journal.id);
              go({ name: 'journals' });
            }
          }}
        >
          <Trash2 size={13} /> Eliminar
        </button>
      </div>

      <div className="editor">
        <input
          className="editor-title"
          aria-label="Título de la entrada"
          placeholder="Título de la entrada"
          value={journal.title}
          onChange={(e) => updateJournal(journal.id, { title: e.target.value })}
        />

        <div className="editor-meta">
          <input
            className="input"
            type="date"
            aria-label="Fecha de la entrada"
            style={{ width: 'auto' }}
            value={journal.date}
            onChange={(e) => updateJournal(journal.id, { date: e.target.value })}
          />

          <select
            className="select"
            aria-label="Cuenta asociada"
            style={{ width: 'auto' }}
            value={journal.accountId ?? ''}
            onChange={(e) => updateJournal(journal.id, { accountId: e.target.value || null })}
          >
            <option value="">Sin cuenta asociada</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>

          <div className="row" style={{ gap: 8 }}>
            <span className="faint" style={{ fontSize: 11.5 }}>
              Cómo me sentí
            </span>
            <MoodPicker value={journal.mood} onChange={(mood) => updateJournal(journal.id, { mood })} />
          </div>

          <div style={{ flex: 1, minWidth: 200 }}>
            <TagInput
              tags={journal.tags}
              onChange={(tags) => updateJournal(journal.id, { tags })}
              suggestions={suggestions}
              placeholder="Etiquetas…"
              label="Etiquetas de la entrada"
            />
          </div>
        </div>

        {journal.preSession?.length > 0 && (
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-head">
              <h2>Checklist previa a la sesión</h2>
              <span className="card-sub spacer">
                {journal.preSession.filter((i) => i.done).length}/{journal.preSession.length} · {journal.date}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {journal.preSession.map((item) => (
                <label key={item.id} className="checkbox" style={{ padding: '6px 8px' }}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() =>
                      updateJournal(journal.id, {
                        preSession: journal.preSession.map((row) =>
                          row.id === item.id ? { ...row, done: !row.done } : row
                        ),
                      })
                    }
                  />
                  <span>{item.text}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <BlockEditor
          blocks={journal.blocks}
          onChange={(blocks) => updateJournal(journal.id, { blocks })}
          trades={trades}
          currency={currency}
        />
      </div>
    </div>
  );
}
