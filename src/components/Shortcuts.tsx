import { Modal } from './ui';

const SHORTCUTS = [
  { keys: 'Ctrl+N', action: 'Nueva operación' },
  { keys: '?', action: 'Abrir este panel de atajos' },
  { keys: 'F1', action: 'Abrir este panel de atajos' },
  { keys: 'Esc', action: 'Cerrar el diálogo o la captura abierta' },
  { keys: 'Tab', action: 'Mover el foco al siguiente control' },
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Atajos de teclado" onClose={onClose}>
      <table className="table">
        <caption className="sr-only">Atajos de teclado</caption>
        <thead>
          <tr>
            <th scope="col">Teclas</th>
            <th scope="col">Acción</th>
          </tr>
        </thead>
        <tbody>
          {SHORTCUTS.map((item) => (
            <tr key={item.keys}>
              <td>
                <kbd className="kbd">{item.keys}</kbd>
              </td>
              <td>{item.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function dialogOpen() {
  return Boolean(document.querySelector('[role="dialog"]'));
}
