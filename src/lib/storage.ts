import type { Database, ElectronApi } from '../types';

/**
 * La app habla siempre con este objeto, nunca con window.api directamente.
 * Dentro de Electron usa el disco; abierta en un navegador suelto (util para
 * desarrollo) cae sobre localStorage para que nada reviente.
 */

const LS_KEY = 'trading-journal-db';

const browserFallback: ElectronApi = {
  async loadDb() {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Database) : (null as unknown as Database);
  },
  async saveDb(db) {
    localStorage.setItem(LS_KEY, JSON.stringify(db));
    return true;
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
    return 'descargas';
  },
  async importBackup() {
    return await new Promise<Database | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        resolve(JSON.parse(await file.text()) as Database);
      };
      input.click();
    });
  },
  async appInfo() {
    return { dataDir: 'navegador (localStorage)', dataFile: '—', version: 'dev', electron: '—' };
  },
  async openDataDir() {},
  async confirm(opts) {
    return window.confirm(`${opts.message || ''}\n\n${opts.detail || ''}`.trim());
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
