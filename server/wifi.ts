// Serves phones on the same Wi-Fi. They only allow the camera over HTTPS, so this makes a
// certificate for this computer. Nobody else vouches for it: phones warn once, and that's expected.
import { execFileSync } from 'node:child_process';
import { X509Certificate, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createPlainServer, type RequestListener } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { createServer, type Server } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

/** This computer's address at home: Wi-Fi or cable, not a VPN. */
export function homeAddress() {
  const found = Object.entries(networkInterfaces()).flatMap(([name, all = []]) => all.filter((a) => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(({ address }) => ({ name, address })));
  return (found.find(({ name }) => /^(en|eth|wl|wi-?fi)/i.test(name)) ?? found[0])?.address;
}

/**
 * A certificate for the address, and `ca`, the one a phone can trust to stop the warning. What a
 * phone trusts is limited to this address, and its key is thrown away after this one use, so it
 * can never vouch for any other website. Kept until it's about to expire or the address changes.
 */
export function certificate(dataDir: string, address: string) {
  const dir = join(dataDir, 'wifi'), file = (name: string) => join(dir, name), read = (name: string) => readFileSync(file(name));
  const good = ['cert.pem', 'key.pem', 'ca.pem'].every((name) => existsSync(file(name))) && (() => { const c = new X509Certificate(read('cert.pem')); return !!c.checkIP(address) && Date.parse(c.validTo) > Date.now() + 7 * 864e5; })();
  if (!good) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe', cwd: dir });
    // The two need different names, or the second one looks self-signed.
    const settings = (name: string) => `[req]
distinguished_name = dn
prompt = no
[dn]
CN = ${name}
[ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign
subjectKeyIdentifier = hash
nameConstraints = critical, permitted;IP:${address}/255.255.255.255
[leaf]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:${address}
`;
    writeFileSync(file('ca.cnf'), settings(`Party Cam on ${address}`));
    writeFileSync(file('leaf.cnf'), settings(address));
    try {
      openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365', '-config', 'ca.cnf', '-extensions', 'ca', '-keyout', 'once.pem', '-out', 'ca.pem');
      openssl('req', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-config', 'leaf.cnf', '-keyout', 'key.pem', '-out', 'request.pem');
      openssl('x509', '-req', '-in', 'request.pem', '-CA', 'ca.pem', '-CAkey', 'once.pem', '-set_serial', `0x${randomBytes(8).toString('hex')}`, '-sha256', '-days', '364', '-extfile', 'leaf.cnf', '-extensions', 'leaf', '-out', 'cert.pem');
    } finally {
      for (const name of ['once.pem', 'request.pem', 'ca.cnf', 'leaf.cnf']) rmSync(file(name), { force: true });
    }
    chmodSync(file('key.pem'), 0o600);
  }
  return { cert: read('cert.pem'), key: read('key.pem'), ca: read('ca.pem') };
}

/** /trust explains how a phone can trust this computer, and /trust/certificate.crt is what it downloads. */
const withTrust = (handler: RequestListener, ca: Buffer): RequestListener => (req, res) => {
  const path = req.url?.split('?')[0];
  if (path === '/trust/certificate.crt') { res.writeHead(200, { 'content-type': 'application/x-x509-ca-cert', 'cache-control': 'no-store' }).end(new X509Certificate(ca).raw); return; }
  if (path !== '/trust') { handler(req, res); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Trust this computer · Party Cam</title>
<style>body{font:17px/1.45 -apple-system,sans-serif;max-width:34rem;margin:0 auto;padding:28px 20px}h1{font-size:26px;line-height:1.2}li{margin:14px 0}a.button{display:block;text-align:center;padding:14px;border-radius:26px;background:CanvasText;color:Canvas;text-decoration:none;font-weight:600}small{opacity:.7}</style>
<h1>Open Party Cam without a warning</h1>
<ol><li><a class="button" href="/trust/certificate.crt">Download certificate</a> Tap <b>Allow</b>, then close the message.</li>
<li>Open <b>Settings</b>. Near the top, tap <b>Profile Downloaded</b>, then <b>Install</b>.</li>
<li>In Settings, go to <b>General › About › Certificate Trust Settings</b> and turn on <b>Party Cam</b>.</li>
<li><a href="https://${req.headers.host}/camera/">Open Party Cam</a></li></ol>
<p><small>It only works for this computer’s address. When you’re done, remove it in Settings › General › VPN &amp; Device Management.</small></p></html>`);
};

const TLS_START = 22; // the first byte of every secure connection

/**
 * One port for both: secure connections get the app, and people who left out the "https" are sent
 * there. Without this, their phone only says that the connection was lost.
 */
export function serveBoth(handler: RequestListener, { cert, key, ca }: ReturnType<typeof certificate>): Server {
  const secure = createSecureServer({ cert, key }, withTrust(handler, ca));
  secure.requestTimeout = 30 * 60e3; // large videos over slow connections
  // Says in the terminal how far a phone gets: that it connected, and why if it refused.
  const note = (socket: { remoteAddress?: string }, text: string) => console.log(`${new Date().toLocaleTimeString()} ${socket.remoteAddress ?? '?'} ${text}`);
  const known = new Set<string>();
  secure.on('secureConnection', (socket) => { const from = socket.remoteAddress ?? ''; if (!known.has(from)) { known.add(from); note(socket, 'connected securely'); } });
  secure.on('tlsClientError', (error: NodeJS.ErrnoException, socket) => note(socket, `couldn’t connect securely: ${error.code ?? error.message}`));
  const plain = createPlainServer(withTrust((req, res) => { res.writeHead(302, { location: `https://${req.headers.host}${req.url}`, connection: 'close' }).end(); }, ca));
  return createServer((socket) => {
    socket.on('error', () => socket.destroy()); // phones come and go
    socket.setTimeout(30e3, () => socket.destroy());
    socket.once('data', (start) => {
      socket.pause();
      socket.setTimeout(0);
      socket.removeAllListeners('timeout');
      socket.unshift(start);
      (start[0] === TLS_START ? secure : plain).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
  });
}

export function serveWifi(handler: RequestListener, dataDir: string, address: string, port: number): Server {
  const server = serveBoth(handler, certificate(dataDir, address));
  server.listen(port, address, () => console.log(`On your Wi-Fi: https://${address}:${port}`));
  return server;
}
