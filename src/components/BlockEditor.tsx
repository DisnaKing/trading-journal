import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Heading,
  ImagePlus,
  Link2,
  Minus,
  Plus,
  Quote,
  SquareCheckBig,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type { Block, BlockType, Currency, Trade } from '../types';
import { uid } from '../lib/id';
import { imagesFromDataTransfer, storage, storeImage } from '../lib/storage';
import { Lightbox, Modal, usePasteImages } from './ui';
import { TradeChip } from './TradesTable';
import { shortDate } from '../lib/format';
import { tradeDay } from '../lib/calc';

/** Textarea que crece con el contenido, para que no aparezcan scrolls internos. */
function AutoTextarea({
  value,
  onChange,
  className,
  placeholder,
  label,
  onEnter,
  onBackspaceEmpty,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  label?: string;
  onEnter?: () => void;
  onBackspaceEmpty?: () => void;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  return (
    <textarea
      ref={ref}
      rows={1}
      className={`block-text ${className || ''}`}
      aria-label={label ?? placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (onEnter && e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onEnter();
        }
        if (onBackspaceEmpty && e.key === 'Backspace' && value === '') {
          e.preventDefault();
          onBackspaceEmpty();
        }
      }}
    />
  );
}

export function newBlock(type: BlockType, extra: Partial<Block> = {}): Block {
  const base: Block = { id: uid('blk'), type };
  if (type === 'checklist') base.items = [{ id: uid('itm'), text: '', done: false }];
  if (type === 'heading' || type === 'text' || type === 'quote') base.text = '';
  return { ...base, ...extra };
}

export function BlockEditor({
  blocks,
  onChange,
  trades,
  currency,
}: {
  blocks: Block[];
  onChange: (blocks: Block[]) => void;
  trades: Trade[];
  currency: Currency;
}) {
  const [zoom, setZoom] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const update = (id: string, patch: Partial<Block>) =>
    onChange(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const remove = (id: string) => onChange(blocks.filter((b) => b.id !== id));

  const move = (id: string, delta: number) => {
    const index = blocks.findIndex((b) => b.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const append = (block: Block) => onChange([...blocks, block]);

  const insertAfter = (id: string, block: Block) => {
    const index = blocks.findIndex((b) => b.id === id);
    const next = [...blocks];
    next.splice(index + 1, 0, block);
    onChange(next);
  };

  // Ctrl+V en cualquier punto del editor añade la captura como bloque de imagen.
  usePasteImages((urls) => onChange([...blocks, ...urls.map((src) => newBlock('image', { src, caption: '' }))]));

  const addImages = async (files: File[]) => {
    const created: Block[] = [];
    for (const file of files) created.push(newBlock('image', { src: await storeImage(file), caption: '' }));
    if (created.length) onChange([...blocks, ...created]);
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const files = imagesFromDataTransfer(e.dataTransfer);
        if (!files.length) return;
        e.preventDefault();
        void addImages(files);
      }}
    >
      {blocks.map((block) => (
        <div className="block" key={block.id}>
          <div className="block-handle">
            <button onClick={() => move(block.id, -1)} aria-label="Subir bloque" title="Subir bloque">
              <ArrowUp size={12} />
            </button>
            <button onClick={() => move(block.id, 1)} aria-label="Bajar bloque" title="Bajar bloque">
              <ArrowDown size={12} />
            </button>
            <button onClick={() => remove(block.id)} aria-label="Eliminar bloque" title="Eliminar bloque">
              <Trash2 size={12} />
            </button>
          </div>

          {block.type === 'heading' && (
            <AutoTextarea
              className="heading"
              label="Título de sección"
              placeholder="Título de sección"
              value={block.text || ''}
              onChange={(text) => update(block.id, { text })}
              onEnter={() => insertAfter(block.id, newBlock('text'))}
            />
          )}

          {block.type === 'text' && (
            <AutoTextarea
              label="Texto del diario"
              placeholder="Escribe aquí… (Mayús+Enter para salto de línea)"
              value={block.text || ''}
              onChange={(text) => update(block.id, { text })}
              onEnter={() => insertAfter(block.id, newBlock('text'))}
            />
          )}

          {block.type === 'quote' && (
            <AutoTextarea
              className="quote"
              label="Cita"
              placeholder="Una idea que quieras recordar…"
              value={block.text || ''}
              onChange={(text) => update(block.id, { text })}
            />
          )}

          {block.type === 'divider' && (
            <div className="block-divider">
              <hr />
            </div>
          )}

          {block.type === 'image' && block.src && (
            <div className="block-image">
              <button type="button" className="block-image-open" onClick={() => setZoom(block.src!)}>
                <img src={block.src} alt={block.caption || 'Captura del diario'} />
              </button>
              <input
                aria-label="Pie de foto"
                placeholder="Añade un pie de foto"
                value={block.caption || ''}
                onChange={(e) => update(block.id, { caption: e.target.value })}
              />
            </div>
          )}

          {block.type === 'checklist' && (
            <ChecklistBlock block={block} onUpdate={(patch) => update(block.id, patch)} onRemove={() => remove(block.id)} />
          )}

          {block.type === 'trade' && (
            <TradeChip trade={trades.find((t) => t.id === block.tradeId)} currency={currency} />
          )}
        </div>
      ))}

      <div className="add-block-bar">
        <button className="btn btn-sm" onClick={() => append(newBlock('text'))}>
          <Type size={13} /> Texto
        </button>
        <button className="btn btn-sm" onClick={() => append(newBlock('heading'))}>
          <Heading size={13} /> Título
        </button>
        <button className="btn btn-sm" onClick={async () => addImagesFromPicker(append)}>
          <ImagePlus size={13} /> Imagen
        </button>
        <button className="btn btn-sm" onClick={() => append(newBlock('checklist'))}>
          <SquareCheckBig size={13} /> Checklist
        </button>
        <button className="btn btn-sm" onClick={() => append(newBlock('quote'))}>
          <Quote size={13} /> Cita
        </button>
        <button className="btn btn-sm" onClick={() => setPicking(true)}>
          <Link2 size={13} /> Operación
        </button>
        <button className="btn btn-sm" onClick={() => append(newBlock('divider'))}>
          <Minus size={13} /> Separador
        </button>
      </div>

      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}

      {picking && (
        <TradePicker
          trades={trades}
          currency={currency}
          onPick={(trade) => {
            append(newBlock('trade', { tradeId: trade.id }));
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

async function addImagesFromPicker(append: (block: Block) => void) {
  const urls = await storage.pickImages();
  for (const src of urls) append(newBlock('image', { src, caption: '' }));
}

function ChecklistBlock({
  block,
  onUpdate,
  onRemove,
}: {
  block: Block;
  onUpdate: (patch: Partial<Block>) => void;
  onRemove: () => void;
}) {
  const items = block.items || [];

  const setItems = (next: typeof items) => onUpdate({ items: next });

  return (
    <div>
      {items.map((item, index) => (
        <div className={item.done ? 'check-row done' : 'check-row'} key={item.id}>
          <input
            type="checkbox"
            aria-label={item.text || `Punto ${index + 1} de la checklist`}
            checked={item.done}
            onChange={(e) =>
              setItems(items.map((i) => (i.id === item.id ? { ...i, done: e.target.checked } : i)))
            }
          />
          <AutoTextarea
            label={`Texto del punto ${index + 1}`}
            placeholder="Regla o tarea…"
            value={item.text}
            onChange={(text) => setItems(items.map((i) => (i.id === item.id ? { ...i, text } : i)))}
            onEnter={() => {
              const next = [...items];
              next.splice(index + 1, 0, { id: uid('itm'), text: '', done: false });
              setItems(next);
            }}
            onBackspaceEmpty={() => {
              if (items.length === 1) onRemove();
              else setItems(items.filter((i) => i.id !== item.id));
            }}
          />
          <button onClick={() => setItems(items.filter((i) => i.id !== item.id))} aria-label={`Quitar punto ${index + 1}`} title={`Quitar punto ${index + 1}`}>
            <X size={12} />
          </button>
        </div>
      ))}
      <button
        className="btn btn-ghost btn-sm"
        style={{ marginLeft: 8 }}
        onClick={() => setItems([...items, { id: uid('itm'), text: '', done: false }])}
      >
        <Plus size={12} /> Añadir punto
      </button>
    </div>
  );
}

function TradePicker({
  trades,
  currency,
  onPick,
  onClose,
}: {
  trades: Trade[];
  currency: Currency;
  onPick: (trade: Trade) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');

  const filtered = trades
    .filter((t) => t.symbol.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (b.closedAt || b.openedAt).localeCompare(a.closedAt || a.openedAt))
    .slice(0, 40);

  return (
    <Modal title="Enlazar una operación" onClose={onClose}>
      <input
        className="input"
        aria-label="Buscar operación por símbolo"
        placeholder="Buscar por símbolo…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
        {filtered.length === 0 && <span className="faint">No hay operaciones que coincidan.</span>}
        {filtered.map((trade) => (
          <button
            key={trade.id}
            className="btn"
            style={{ justifyContent: 'flex-start', padding: 0, border: 'none', background: 'none' }}
            onClick={() => onPick(trade)}
          >
            <div style={{ width: '100%' }}>
              <TradeChip trade={trade} currency={currency} />
              <div className="faint" style={{ fontSize: 11, paddingLeft: 14, marginTop: -3 }}>
                {shortDate(tradeDay(trade))}
              </div>
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Texto plano de un journal, para buscar y para el resumen de la tarjeta. */
export function blocksToText(blocks: Block[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'checklist') return (block.items || []).map((i) => i.text).join(' ');
      if (block.type === 'image') return block.caption || '';
      return block.text || '';
    })
    .filter(Boolean)
    .join(' ');
}
