import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Runs the API inside the development server, so one command is enough. */
const api = (): Plugin => ({
  name: 'party-cam-api',
  apply: 'serve',
  async configureServer(server) {
    const [{ createApp, pageFor }, { readConfig }] = await Promise.all([import('./server/app.ts'), import('./server/config.ts')]);
    const app = await createApp(readConfig());
    server.middlewares.use((req, res, next) => { if (req.url?.startsWith('/api/')) { app.handler(req, res); return; } req.url = pageFor(req.url ?? '/'); next(); });
    server.httpServer?.on('close', app.close);
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), api()],
  server: { port: 8080, strictPort: true },
  build: { rollupOptions: { input: ['index.html', 'camera/index.html', 'host-dashboard/index.html', 'organizer/index.html'] } },
});
