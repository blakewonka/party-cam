import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { homeAddress, serveWifi } from './wifi.ts';

const config = readConfig();
// `npm run phone`: also for phones on the same Wi-Fi.
const wanted = process.argv.includes('--wifi'), address = wanted ? homeAddress() : undefined, wifiPort = Number(process.env.WIFI_PORT) || 8443;
if (wanted && !address) console.log('No Wi-Fi found, so phones can’t reach this computer.');
const app = createApp({ ...config, wifi: address ? `https://${address}:${wifiPort}` : null, distDir: fileURLToPath(new URL('../dist', import.meta.url)) });
const server = createServer(app.handler);
const wifi = address ? serveWifi(app.handler, config.dataDir, address, wifiPort) : null;
server.requestTimeout = 30 * 60e3; // large videos over slow connections
for (const s of [server, wifi]) {
  s?.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.log('\nParty Cam is already running, so there’s nothing to do. To restart it, stop the other one first.');
    process.exit(1);
  });
}
const port = Number(process.env.PORT) || 8080;
// Only this computer by default; set HOST=0.0.0.0 on a server.
server.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`On this computer: http://localhost:${port}`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { wifi?.close(); server.close(() => { app.close(); process.exit(0); }); server.closeAllConnections(); });
