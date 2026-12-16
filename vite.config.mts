import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En desarrollo, Vite y React Refresh necesitan scripts inline, asi que la
// politica de seguridad solo se inyecta en el build que carga Electron.
const csp =
  "default-src 'self'; img-src 'self' media: data: blob:; " +
  "style-src 'self' 'unsafe-inline'; script-src 'self'; " +
  "connect-src 'self' media:; object-src 'none'; base-uri 'none'";

const cspPlugin = {
  name: 'csp-en-produccion',
  transformIndexHtml(html: string, ctx: { server?: unknown }) {
    if (ctx.server) return html;
    return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}" />`);
  },
};

export default defineConfig({
  plugins: [react(), cspPlugin],
  // Rutas relativas: Electron carga el build con file:// en produccion.
  base: './',
  server: { port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
});
