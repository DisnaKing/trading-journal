import { useEffect, useState } from 'react';
import { Cloud, Download, FolderOpen, RefreshCw, Upload, Sparkles } from 'lucide-react';
import { Segmented } from '../components/ui';
import { MAX_FONT_SCALE, MIN_FONT_SCALE, normalizeFontScale } from '../lib/a11ySettings';
import { useStore } from '../store';
import { storage, isElectron } from '../lib/storage';
import { seedDemoData } from '../lib/demo';
import type { AppInfo, UpdateStatus } from '../types';

export function Settings({ onToast }: { onToast: (message: string) => void }) {
  const db = useStore((s) => s.db);
  const replaceDb = useStore((s) => s.replaceDb);
  const updateSettings = useStore((s) => s.updateSettings);
  const dismissRecovered = useStore((s) => s.dismissRecovered);
  const external = useStore((s) => s.external);
  const setExternal = useStore((s) => s.setExternal);
  const [externalBusy, setExternalBusy] = useState(false);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(
    () => (localStorage.getItem('tj-theme') as 'dark' | 'light') || 'dark'
  );

  useEffect(() => {
    void storage.appInfo().then(setInfo);
  }, []);

  useEffect(() => {
    void storage.getUpdateStatus().then(setUpdate);
    return storage.onUpdateStatus(setUpdate);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('tj-theme', theme);
  }, [theme]);

  const runExternal = async (action: () => ReturnType<typeof storage.chooseExternal>, done: string) => {
    setExternalBusy(true);
    try {
      const res = await action();
      if (!res.ok) return onToast(res.error);
      if (res.status) setExternal(res.status);
      if (res.canceled) return;
      onToast(res.status?.error ? 'La copia no se ha podido hacer' : done);
    } finally {
      setExternalBusy(false);
    }
  };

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
          <h2>Apariencia</h2>
        </div>
        <div className="row">
          <span className="dim" style={{ fontSize: 13 }}>
            Tema de la aplicación
          </span>
          <div className="spacer">
            <Segmented
              label="Tema de la aplicación"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'dark', label: 'Oscuro' },
                { value: 'light', label: 'Claro' },
              ]}
            />
          </div>
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <label className="dim" htmlFor="font-scale" style={{ fontSize: 13 }}>
            Tamaño de la interfaz
          </label>
          <div className="spacer row" style={{ gap: 10 }}>
            <input
              id="font-scale"
              type="range"
              min={MIN_FONT_SCALE}
              max={MAX_FONT_SCALE}
              step={10}
              value={normalizeFontScale(db.settings.fontScale)}
              onChange={(e) => updateSettings({ fontScale: normalizeFontScale(e.target.value) })}
            />
            <span className="num">{normalizeFontScale(db.settings.fontScale)} %</span>
          </div>
        </div>
        <label className="row" style={{ marginTop: 12, gap: 8 }}>
          <input
            type="checkbox"
            checked={db.settings.reduceMotion === true}
            onChange={(e) => updateSettings({ reduceMotion: e.target.checked })}
          />
          <span>Reducir animaciones</span>
        </label>
        <label className="row" style={{ marginTop: 10, gap: 8 }}>
          <input
            type="checkbox"
            checked={db.settings.highContrast === true}
            onChange={(e) => updateSettings({ highContrast: e.target.checked })}
          />
          <span>Alto contraste</span>
        </label>
        <label className="row" style={{ marginTop: 10, gap: 8 }}>
          <input
            type="checkbox"
            checked={db.settings.colorBlind === true}
            onChange={(e) => updateSettings({ colorBlind: e.target.checked })}
          />
          <span>Modo para daltonismo: ganancias en azul y pérdidas en naranja, con el signo</span>
        </label>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Checklist previa a la sesión</h2>
          <span className="card-sub spacer">Se copia al diario de cada día</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {db.settings.preSessionTemplate.map((item, index) => (
            <div className="row" key={item.id} style={{ gap: 8 }}>
              <input
                className="input"
                aria-label={`Paso ${index + 1} de la checklist previa`}
                value={item.text}
                onChange={(e) => {
                  const preSessionTemplate = db.settings.preSessionTemplate.map((row, i) =>
                    i === index ? { ...row, text: e.target.value } : row
                  );
                  updateSettings({ preSessionTemplate });
                }}
              />
              <button
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  updateSettings({
                    preSessionTemplate: db.settings.preSessionTemplate.filter((_, i) => i !== index),
                  })
                }
              >
                Quitar
              </button>
            </div>
          ))}
          <button
            className="btn btn-sm"
            onClick={() =>
              updateSettings({
                preSessionTemplate: [
                  ...db.settings.preSessionTemplate,
                  { id: `pre_${Date.now()}`, text: 'Nuevo paso', done: false },
                ],
              })
            }
          >
            Añadir paso
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Tus datos</h2>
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
              const res = await storage.exportBackup(db);
              if (!res.ok) return onToast(res.error);
              if (!res.canceled) onToast('Copia exportada con sus capturas');
            }}
          >
            <Download size={14} /> Exportar copia
          </button>
          <button
            className="btn"
            onClick={async () => {
              // La confirmación y la copia del estado actual las hace el proceso principal.
              const res = await storage.importBackup(db);
              if (!res.ok) return onToast(res.error);
              if (res.canceled) return;
              replaceDb(res.db);
              dismissRecovered(); // ya se ha importado: el aviso de datos dañados sobra
              onToast(res.warnings.length ? res.warnings[0] : 'Datos importados');
            }}
          >
            <Upload size={14} /> Importar copia
          </button>
        </div>

        <p className="faint" style={{ fontSize: 11.5, marginTop: 12, marginBottom: 0 }}>
          En la subcarpeta <code>backups</code> se guardan, por día, cómo estaban los datos antes del primer guardado
          (<code>data-FECHA.json</code>) y lo último que guardaste (<code>data-FECHA-ultima.json</code>), junto con
          las capturas. Se conservan los 15 días más recientes. Exportar crea una carpeta con los datos y las
          capturas; importar acepta esa carpeta o cualquier fichero .json de copia.
        </p>
      </div>

      {isElectron && (
        <div className="card">
          <div className="card-head">
            <h2>Segunda copia</h2>
            <span className="card-sub spacer">Por ejemplo, en una carpeta de la nube</span>
          </div>
          <p className="dim" style={{ fontSize: 13, marginTop: 0 }}>
            Además de la carpeta de datos, la aplicación puede copiar todo a otro sitio cada vez que guardas. Dentro de
            la carpeta que elijas solo escribe en una subcarpeta propia llamada <code>Trading Journal - copias</code>.
          </p>

          {external?.folder ? (
            <div style={{ fontSize: 12.5 }}>
              <div className="faint">Carpeta elegida</div>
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
                {external.folder}
              </code>
              <div style={{ marginTop: 8 }}>
                Última copia correcta:{' '}
                {external.lastOk ? new Date(external.lastOk).toLocaleString('es-ES') : 'todavía ninguna'}
              </div>
              {external.error && (
                <div className="neg" style={{ marginTop: 4 }}>
                  {external.error}
                </div>
              )}
            </div>
          ) : (
            <p className="faint" style={{ fontSize: 12.5, margin: 0 }}>
              Todavía no hay ninguna carpeta elegida.
            </p>
          )}

          <div className="row wrap" style={{ marginTop: 14 }}>
            <button
              className="btn"
              disabled={externalBusy}
              onClick={() => runExternal(() => storage.chooseExternal(), 'Segunda copia activada')}
            >
              <Cloud size={14} /> {external?.folder ? 'Cambiar carpeta' : 'Elegir carpeta para una segunda copia'}
            </button>
            {external?.folder && (
              <>
                <button
                  className="btn"
                  disabled={externalBusy || external.busy}
                  onClick={() => runExternal(() => storage.copyExternalNow(), 'Copia hecha')}
                >
                  Copiar ahora
                </button>
                <button
                  className="btn btn-danger"
                  disabled={externalBusy}
                  onClick={() => runExternal(() => storage.clearExternal(), 'Segunda copia desactivada')}
                >
                  Quitar
                </button>
              </>
            )}
          </div>
          {external?.folder && (
            <p className="faint" style={{ fontSize: 11.5, marginTop: 10, marginBottom: 0 }}>
              Quitar solo deja de copiar; no borra nada de esa carpeta.
            </p>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Probar la aplicación</h2>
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

      <div className="card">
        <div className="card-head">
          <h2>Actualizaciones</h2>
          <span className="card-sub spacer">Se descargan solas; tú decides cuándo reiniciar</span>
        </div>
        <div className="row wrap">
          <span className="dim" style={{ fontSize: 13 }}>
            Versión instalada:{' '}
            <strong style={{ color: 'var(--text)' }}>{info?.version || update?.currentVersion || '—'}</strong>
          </span>
        </div>
        <p className="dim" style={{ fontSize: 13, marginBottom: 0 }}>
          {update?.message ||
            (update?.status === 'idle'
              ? 'Pulsa Buscar actualizaciones para comprobar si hay una versión nueva.'
              : 'Cargando el estado de las actualizaciones…')}
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <button
            className="btn"
            disabled={!update?.enabled || update?.status === 'checking' || update?.status === 'downloading'}
            onClick={async () => {
              const next = await storage.checkForUpdates();
              setUpdate(next);
            }}
          >
            <RefreshCw size={14} /> Buscar actualizaciones
          </button>
          {update?.status === 'ready' && (
            <button
              className="btn btn-primary"
              onClick={async () => {
                const res = await storage.installUpdate();
                if (!res.ok) onToast(res.error);
              }}
            >
              Reiniciar y actualizar
            </button>
          )}
        </div>
        <p className="faint" style={{ fontSize: 11.5, marginTop: 12, marginBottom: 0 }}>
          Las actualizaciones no tocan tus datos de %APPDATA%\Trading Journal. En desarrollo o sin instalar, este
          botón no busca nada.
        </p>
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
