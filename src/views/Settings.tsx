import { useEffect, useState } from 'react';
import { Download, FolderOpen, Moon, Sun, Upload, Sparkles } from 'lucide-react';
import { useStore } from '../store';
import { storage, isElectron } from '../lib/storage';
import { seedDemoData } from '../lib/demo';
import type { AppInfo } from '../types';

export function Settings({ onToast }: { onToast: (message: string) => void }) {
  const db = useStore((s) => s.db);
  const replaceDb = useStore((s) => s.replaceDb);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('tj-theme') as 'dark' | 'light') || 'dark'
  );

  useEffect(() => {
    void storage.appInfo().then(setInfo);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('tj-theme', theme);
  }, [theme]);

  const counts = {
    accounts: db.accounts.length,
    trades: db.trades.filter((t) => !t.backtestId).length,
    backtestTrades: db.trades.filter((t) => t.backtestId).length,
    backtests: db.backtests.length,
    journals: db.journals.length,
    images: new Set(
      db.trades.flatMap((t) => t.images).concat(db.journals.flatMap((j) => j.blocks.map((b) => b.src || '')))
    ).size,
  };

  return (
    <div className="page" style={{ maxWidth: 780 }}>
      <div className="card">
        <div className="card-head">
          <h3>Apariencia</h3>
        </div>
        <div className="row">
          <span className="dim" style={{ fontSize: 13 }}>
            Tema de la aplicación
          </span>
          <div className="segmented spacer">
            <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>
              <Moon size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
              Oscuro
            </button>
            <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>
              <Sun size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
              Claro
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Tus datos</h3>
          <span className="card-sub spacer">Todo se guarda en tu ordenador, nada sale de aquí</span>
        </div>

        <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(4, 1fr)', borderTop: 'none', paddingTop: 0 }}>
          <div className="mini-stat">
            <span className="k">Cuentas</span>
            <span className="v">{counts.accounts}</span>
          </div>
          <div className="mini-stat">
            <span className="k">Operaciones</span>
            <span className="v">{counts.trades}</span>
          </div>
          <div className="mini-stat">
            <span className="k">Sesiones de prueba</span>
            <span className="v">
              {counts.backtests} <span className="faint" style={{ fontSize: 11 }}>({counts.backtestTrades} ops)</span>
            </span>
          </div>
          <div className="mini-stat">
            <span className="k">Entradas de diario</span>
            <span className="v">{counts.journals}</span>
          </div>
        </div>

        {info && (
          <div style={{ marginTop: 16, fontSize: 12.5 }}>
            <div className="faint">Carpeta de datos</div>
            <code
              style={{
                display: 'block',
                marginTop: 4,
                padding: '8px 10px',
                background: 'var(--surface-2)',
                border: '1px solid var(--border-soft)',
                fontSize: 11.5,
                wordBreak: 'break-all',
              }}
            >
              {info.dataDir}
            </code>
          </div>
        )}

        <div className="row wrap" style={{ marginTop: 14 }}>
          {isElectron && (
            <button className="btn" onClick={() => storage.openDataDir()}>
              <FolderOpen size={14} /> Abrir carpeta
            </button>
          )}
          <button
            className="btn"
            onClick={async () => {
              const path = await storage.exportBackup(db);
              if (path) onToast('Copia de seguridad guardada');
            }}
          >
            <Download size={14} /> Exportar copia
          </button>
          <button
            className="btn"
            onClick={async () => {
              const imported = await storage.importBackup();
              if (!imported) return;
              const ok = await storage.confirm({
                title: 'Importar copia',
                message: '¿Sustituir todos los datos actuales?',
                detail: `Se reemplazarán ${counts.trades} operaciones y ${counts.journals} entradas por las del fichero.`,
                confirmLabel: 'Sustituir',
              });
              if (ok) {
                replaceDb(imported);
                onToast('Datos importados');
              }
            }}
          >
            <Upload size={14} /> Importar copia
          </button>
        </div>

        <p className="faint" style={{ fontSize: 11.5, marginTop: 12, marginBottom: 0 }}>
          La aplicación guarda una copia automática cada día en la subcarpeta <code>backups</code>, y conserva las 15
          más recientes.
        </p>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Probar la aplicación</h3>
        </div>
        <p className="dim" style={{ fontSize: 13, marginTop: 0 }}>
          Añade una cuenta de ejemplo con tres meses de operaciones, una sesión de backtesting y varias entradas de
          diario, para ver cómo queda todo lleno. No toca lo que ya tengas.
        </p>
        <button
          className="btn"
          onClick={async () => {
            const ok = await storage.confirm({
              title: 'Datos de ejemplo',
              message: '¿Añadir datos de ejemplo?',
              detail: 'Se creará una cuenta llamada "Cuenta de ejemplo" que puedes borrar cuando quieras.',
              confirmLabel: 'Añadir',
            });
            if (!ok) return;
            replaceDb(seedDemoData(db));
            onToast('Datos de ejemplo añadidos');
          }}
        >
          <Sparkles size={14} /> Generar datos de ejemplo
        </button>
      </div>

      {info && (
        <div className="faint" style={{ fontSize: 11.5, textAlign: 'center' }}>
          Trading Journal {info.version}
          {info.electron !== '—' && ` · Electron ${info.electron}`}
        </div>
      )}
    </div>
  );
}
