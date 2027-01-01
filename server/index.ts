import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';

const app = createApp({ ...readConfig(), distDir: fileURLToPath(new URL('../dist', import.meta.url)) });
const server = createServer(app.handler);
server.requestTimeout = 30 * 60e3; // large videos over slow connections
const port = Number(process.env.PORT) || 8080;
// Only this computer by default; set HOST=0.0.0.0 on a server.
server.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`Camera:         http://localhost:${port}/camera\nHost dashboard: http://localhost:${port}/host-dashboard`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { server.close(() => { app.close(); process.exit(0); }); server.closeAllConnections(); });
