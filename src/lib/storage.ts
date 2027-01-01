import type { Database, ElectronApi, ExternalStatus, Failure, UpdateStatus } from '../types';
import { emptyDatabase, migrateDb } from './migrate';

/**
 * La app habla siempre con este objeto, nunca con window.api directamente.
 * Dentro de Electron usa el disco; abierta en un navegador suelto (util para
 * desarrollo) cae sobre localStorage para que nada reviente.
 */

const LS_KEY = 'trading-journal-db';

const EMPTY: Database = emptyDatabase();

const NO_EXTERNAL: ExternalStatus = { folder: null, copyDir: null, lastOk: null, error: null, configError: null, busy: false };
const DESKTOP_ONLY: Failure = { ok: false, error: 'Solo está disponible en la aplicación de escritorio.' };
const BROWSER_UPDATE_STATUS: UpdateStatus = {
  enabled: false,
  status: 'disabled',
  currentVersion: 'dev',
  availableVersion: null,
  percent: 0,
  error: null,
  message: 'Las actualizaciones solo están disponibles en la aplicación instalada.',
};

/** Versión corta de la validación de electron/db.js, para el modo navegador. */
function validateBackup(parsed: unknown): Database | string {
  const isList = (v: unknown) => Array.isArray(v);
  const obj = parsed as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object' || !isList(obj.accounts) || !isList(obj.trades)) {
    return 'El fichero no es una copia de Trading Journal.';
  }
  for (const key of ['strategies', 'backtests', 'journals']) {
    if (obj[key] !== undefined && !isList(obj[key])) return `El fichero no es válido: "${key}" no es una lista correcta.`;
  }
  // No mezclar con EMPTY: EMPTY ya trae la versión vigente y una copia
  // antigua sin `version` se saltaría el recálculo con multiplicador.
  return migrateDb(obj);
}

const browserFallback: ElectronApi = {
  async loadDb() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return { ok: true, db: EMPTY };
      try {
        return { ok: true, db: migrateDb(JSON.parse(raw)) };
      } catch {
        // Se aparta el texto roto en vez de pisarlo en el próximo guardado.
        const apart = `${LS_KEY}-corrupto-${Date.now()}`;
        localStorage.setItem(apart, raw);
        return { ok: true, db: EMPTY, notice: { kind: 'corrupt', damagedFile: `localStorage (${apart})`, backup: null, stillDamaged: true } };
      }
    } catch (err) {
      return { ok: false, error: `No se ha podido leer el almacenamiento del navegador: ${String(err)}` };
    }
  },
  async saveDb(db) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(db));
      return { ok: true, warnings: [] };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  },
  async saveMedia(bytes, mime) {
    // Sin acceso a disco, la imagen se incrusta como data URL.
    const blob = new Blob([bytes as BlobPart], { type: mime || 'image/png' });
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  },
  async pickImages() {
    return await new Promise<string[]>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.onchange = async () => {
        const files = [...(input.files || [])];
        const urls: string[] = [];
        for (const file of files) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          urls.push(await browserFallback.saveMedia(bytes, file.type, file.name));
        }
        resolve(urls);
      };
      input.click();
    });
  },
  async deleteMedia() {
    return true;
  },
  async exportBackup(db) {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trading-journal.json';
    a.click();
    URL.revokeObjectURL(url);
    return { ok: true, path: 'descargas' };
  },
  async importBackup() {
    return await new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve({ ok: true, canceled: true });
        let parsed: unknown;
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          return resolve({ ok: false, error: 'El fichero no es un JSON válido. No se ha cambiado nada.' });
        }
        const db = validateBackup(parsed);
        if (typeof db === 'string') return resolve({ ok: false, error: db });
        const sure = window.confirm('¿Sustituir todos los datos actuales por los del fichero?');
        resolve(sure ? { ok: true, db, warnings: [] } : { ok: true, canceled: true });
      };
      input.click();
    });
  },
  async getExternal() {
    return NO_EXTERNAL;
  },
  async chooseExternal() {
    return DESKTOP_ONLY;
  },
  async clearExternal() {
    return DESKTOP_ONLY;
  },
  async copyExternalNow() {
    return DESKTOP_ONLY;
  },
  onBackupStatus() {
    return () => {};
  },
  onBackupWarning() {
    return () => {};
  },
  onNotice() {
    return () => {};
  },
  onFlushRequest() {
    return () => {};
  },
  async dismissNotice() {},
  async appInfo() {
    return { dataDir: 'navegador (localStorage)', dataFile: '—', version: 'dev', electron: '—' };
  },
  async openDataDir() {},
  async confirm(opts) {
    return window.confirm(`${opts.message || ''}\n\n${opts.detail || ''}`.trim());
  },
  async getUpdateStatus() {
    return BROWSER_UPDATE_STATUS;
  },
  async checkForUpdates() {
    return BROWSER_UPDATE_STATUS;
  },
  async installUpdate() {
    return DESKTOP_ONLY;
  },
  onUpdateStatus() {
    return () => {};
  },
};

export const isElectron = typeof window !== 'undefined' && Boolean(window.api);

export const storage: ElectronApi = isElectron ? window.api : browserFallback;

/** Convierte un File o Blob (arrastrado o pegado) en una URL guardada. */
export async function storeImage(file: File | Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file instanceof File ? file.name : null;
  return storage.saveMedia(bytes, file.type || null, name);
}

/** Saca las imagenes de un evento de pegado o de arrastre. */
export function imagesFromDataTransfer(data: DataTransfer | null): File[] {
  if (!data) return [];
  return [...data.files].filter((file) => file.type.startsWith('image/'));
}
