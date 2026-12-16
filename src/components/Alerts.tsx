import { AlertTriangle } from 'lucide-react';
import { useStore } from '../store';

/** Avisos que no desaparecen solos: hasta que se arregla lo que dicen o se descartan. */
export function Alerts() {
  const saveError = useStore((s) => s.saveError);
  const recoveredFrom = useStore((s) => s.recoveredFrom);
  const external = useStore((s) => s.external);
  const backupWarning = useStore((s) => s.backupWarning);
  const missingBackup = useStore((s) => s.missingBackup);
  const mediaWarning = useStore((s) => s.mediaWarning);
  const retrySave = useStore((s) => s.retrySave);
  const dismissRecovered = useStore((s) => s.dismissRecovered);
  const go = useStore((s) => s.go);

  const externalError = external?.configError ?? (external?.folder ? external.error : null);
  const copyWarning = backupWarning ?? mediaWarning;
  if (!saveError && !recoveredFrom && !missingBackup && !externalError && !copyWarning) return null;

  return (
    <div className="alerts" role="alert">
      {saveError && (
        <div className="alert">
          <AlertTriangle size={16} />
          <div className="alert-text">
            <strong>No se han podido guardar los últimos cambios. No cierres la aplicación.</strong>
            <span>{saveError} Se vuelve a intentar solo cada pocos segundos.</span>
          </div>
          <button className="btn" onClick={() => void retrySave()}>
            Reintentar
          </button>
        </div>
      )}

      {recoveredFrom && (
        <div className="alert">
          <AlertTriangle size={16} />
          <div className="alert-text">
            <strong>El fichero de datos estaba dañado y la aplicación ha arrancado vacía.</strong>
            <span>
              Se ha apartado en <code>{recoveredFrom}</code>. Puedes importar la última copia desde Ajustes.
            </span>
          </div>
          <button className="btn" onClick={() => go({ name: 'settings' })}>
            Ir a Ajustes
          </button>
          <button className="btn btn-ghost" onClick={dismissRecovered}>
            Entendido
          </button>
        </div>
      )}

      {missingBackup && (
        <div className="alert">
          <AlertTriangle size={16} />
          <div className="alert-text">
            <strong>No se ha encontrado data.json y la aplicación ha arrancado vacía.</strong>
            <span>
              La copia más reciente es <code>{missingBackup}</code>. Puedes importarla desde Ajustes.
            </span>
          </div>
          <button className="btn" onClick={() => go({ name: 'settings' })}>
            Ir a Ajustes
          </button>
          <button className="btn btn-ghost" onClick={dismissRecovered}>
            Entendido
          </button>
        </div>
      )}

      {externalError && (
        <div className="alert">
          <AlertTriangle size={16} />
          <div className="alert-text">
            <strong>{external?.configError ? 'La segunda copia está parada.' : 'No se ha podido hacer la segunda copia.'}</strong>
            <span>{externalError}{external?.configError ? '' : ' Tus datos siguen guardados en este ordenador.'}</span>
          </div>
          <button className="btn" onClick={() => go({ name: 'settings' })}>
            Ir a Ajustes
          </button>
        </div>
      )}

      {copyWarning && (
        <div className="alert">
          <AlertTriangle size={16} />
          <div className="alert-text">
            <strong>Los cambios se han guardado, pero ha fallado una copia de seguridad.</strong>
            <span>{copyWarning}</span>
          </div>
        </div>
      )}
    </div>
  );
}
