import { useMemo, useState } from 'react';
import { CalendarDays, NotebookPen, Pin, Plus, Search, X } from 'lucide-react';
import { useStore } from '../store';
import { blocksToText, newBlock } from '../components/BlockEditor';
import { Empty, Modal, moodEmoji, moodLabel } from '../components/ui';
import { shortDate } from '../lib/format';
import { todayKey } from '../lib/calc';
import type { Block, Journal } from '../types';

/* Plantillas: rellenan la entrada con la estructura de siempre para no
   empezar desde una pagina en blanco. */
const TEMPLATES: { id: string; name: string; description: string; build: () => Block[] }[] = [
  {
    id: 'blank',
    name: 'En blanco',
    description: 'Un bloque de texto y a escribir.',
    build: () => [newBlock('text')],
  },
  {
    id: 'daily',
    name: 'Revisión del día',
    description: 'Cómo fue la sesión, aciertos, errores y plan para mañana.',
    build: () => [
      newBlock('heading', { text: 'Cómo ha ido la sesión' }),
      newBlock('text'),
      newBlock('heading', { text: 'Lo que hice bien' }),
      newBlock('checklist'),
      newBlock('heading', { text: 'Lo que tengo que corregir' }),
      newBlock('checklist'),
      newBlock('heading', { text: 'Plan para mañana' }),
      newBlock('text'),
    ],
  },
  {
    id: 'weekly',
    name: 'Revisión semanal',
    description: 'Números de la semana, patrones detectados y objetivos.',
    build: () => [
      newBlock('heading', { text: 'Números de la semana' }),
      newBlock('text'),
      newBlock('heading', { text: 'Patrones que se repiten' }),
      newBlock('text'),
      newBlock('heading', { text: 'Objetivos para la semana que viene' }),
      newBlock('checklist'),
    ],
  },
  {
    id: 'plan',
    name: 'Plan de trading',
    description: 'Reglas de entrada, gestión y límites, en formato checklist.',
    build: () => [
      newBlock('heading', { text: 'Condiciones para operar' }),
      newBlock('checklist'),
      newBlock('heading', { text: 'Gestión del riesgo' }),
      newBlock('checklist'),
      newBlock('heading', { text: 'Cuándo dejo de operar' }),
      newBlock('checklist'),
      newBlock('quote', { text: 'La disciplina vale más que la predicción.' }),
    ],
  },
  {
    id: 'postmortem',
    name: 'Análisis de un error',
    description: 'Para diseccionar una operación que salió mal.',
    build: () => [
      newBlock('heading', { text: 'Qué pasó' }),
      newBlock('text'),
      newBlock('heading', { text: 'Por qué entré' }),
      newBlock('text'),
      newBlock('heading', { text: 'Dónde se torció' }),
      newBlock('text'),
      newBlock('heading', { text: 'Regla que añado para que no se repita' }),
      newBlock('checklist'),
    ],
  },
];

export function Journals() {
  const journals = useStore((s) => s.db.journals);
  const addJournal = useStore((s) => s.addJournal);
  const updateJournal = useStore((s) => s.updateJournal);
  const template = useStore((s) => s.db.settings.preSessionTemplate);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const accounts = useStore((s) => s.db.accounts);
  const go = useStore((s) => s.go);

  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [picking, setPicking] = useState(false);

  const allTags = useMemo(
    () => [...new Set(journals.flatMap((j) => j.tags))].sort(),
    [journals]
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return journals
      .filter((journal) => {
        if (tag && !journal.tags.includes(tag)) return false;
        if (!needle) return true;
        const haystack = `${journal.title} ${journal.tags.join(' ')} ${blocksToText(journal.blocks)}`.toLowerCase();
        return haystack.includes(needle);
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [journals, query, tag]);

  const create = (entry: (typeof TEMPLATES)[number]) => {
    const journal = addJournal({
      title: entry.id === 'blank' ? '' : entry.name,
      date: todayKey(),
      accountId: activeAccountId,
      mood: null,
      tags: [],
      preSession: template.map((item) => ({ ...item, done: false })),
      pinned: false,
      blocks: entry.build(),
    });
    setPicking(false);
    go({ name: 'journal', id: journal.id });
  };

  return (
    <div className="page">
      <div className="toolbar">
        <div className="search">
          <Search size={14} />
          <input
            className="input"
            aria-label="Buscar en el diario"
            placeholder="Buscar en todas las entradas…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {allTags.length > 0 && (
          <select className="select" style={{ width: 'auto' }} aria-label="Filtrar por etiqueta" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Todas las etiquetas</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        )}

        {(query || tag) && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setQuery('');
              setTag('');
            }}
          >
            <X size={13} /> Limpiar
          </button>
        )}

        <button className="btn btn-primary spacer" onClick={() => setPicking(true)}>
          <Plus size={14} /> Nueva entrada
        </button>
      </div>

      {journals.length === 0 ? (
        <Empty
          icon={<NotebookPen size={22} />}
          title="Tu diario está vacío"
          text="Escribe cómo ha ido la sesión, pega capturas de los gráficos, guarda tus reglas en checklists y enlaza las operaciones de las que quieras acordarte."
          action={
            <button className="btn btn-primary" onClick={() => setPicking(true)}>
              <Plus size={14} /> Escribir la primera
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <Empty icon={<Search size={20} />} title="Ninguna entrada coincide" text="Prueba con otra búsqueda." />
      ) : (
        <div className="journal-list">
          {filtered.map((journal) => (
            <JournalCard
              key={journal.id}
              journal={journal}
              accountName={accounts.find((a) => a.id === journal.accountId)?.name}
              onOpen={() => go({ name: 'journal', id: journal.id })}
              onTogglePin={() => updateJournal(journal.id, { pinned: !journal.pinned })}
            />
          ))}
        </div>
      )}

      {picking && (
        <Modal title="¿Cómo quieres empezar?" onClose={() => setPicking(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {TEMPLATES.map((template) => (
              <button
                key={template.id}
                className="btn"
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '12px 14px' }}
                onClick={() => create(template)}
              >
                <strong style={{ fontSize: 13.5 }}>{template.name}</strong>
                <span className="faint" style={{ fontSize: 12, fontWeight: 400 }}>
                  {template.description}
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function JournalCard({
  journal,
  accountName,
  onOpen,
  onTogglePin,
}: {
  journal: Journal;
  accountName?: string;
  onOpen: () => void;
  onTogglePin: () => void;
}) {
  const images = journal.blocks.filter((b) => b.type === 'image' && b.src).slice(0, 3);
  const excerpt = blocksToText(journal.blocks).slice(0, 220);
  const mood = moodEmoji(journal.mood);
  const moodText = moodLabel(journal.mood);

  return (
    <article className="journal-card">
      <div className="row" style={{ gap: 7 }}>
        <span className="faint" style={{ fontSize: 11 }}>
          <CalendarDays size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
          {shortDate(journal.date)}
        </span>
        {mood && (
          <span style={{ fontSize: 13 }}>
            <span aria-hidden="true">{mood}</span>
            <span className="sr-only">{moodText}</span>
          </span>
        )}
        <button
          className="btn btn-ghost btn-icon spacer"
          style={{ padding: 6, minWidth: 32, minHeight: 32, color: journal.pinned ? 'var(--amber)' : 'var(--text-faint)' }}
          onClick={onTogglePin}
          aria-label={journal.pinned ? 'Quitar de destacados' : 'Destacar'}
          title={journal.pinned ? 'Quitar de destacados' : 'Destacar'}
        >
          <Pin size={13} fill={journal.pinned ? 'currentColor' : 'none'} />
        </button>
      </div>

      <h2>
        <button type="button" className="journal-open" onClick={onOpen}>
          {journal.title || 'Sin título'}
        </button>
      </h2>
      {excerpt && <p className="journal-excerpt">{excerpt}</p>}

      <div className="journal-meta">
        {images.length > 0 && (
          <span className="journal-thumbs">
            {images.map((block, index) => (
              <img key={block.id} src={block.src} alt={`Captura ${index + 1} de ${journal.title || 'la entrada'}`} />
            ))}
          </span>
        )}
        {journal.tags.slice(0, 3).map((t) => (
          <span className="tag" key={t}>
            {t}
          </span>
        ))}
        {journal.preSession?.length > 0 && (
          <span className="faint">
            Checklist {journal.preSession.filter((i) => i.done).length}/{journal.preSession.length}
          </span>
        )}
        {accountName && <span className="spacer faint">{accountName}</span>}
      </div>
    </article>
  );
}

export { TEMPLATES };
