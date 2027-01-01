// Minimal static server for local use and tests. localhost counts as secure, so the camera works.
import { createServer } from 'node:http';
import { access, readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
};

export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!path.endsWith(sep) && !extname(path)) {
        // Like most hosts: /camera goes to /camera/, so the page's relative links work.
        await access(join(root, path, 'index.html'));
        return res.writeHead(302, { location: `${path}/` }).end();
      }
      const rel = path.endsWith(sep) ? join(path, 'index.html') : path;
      const type = types[extname(rel)];
      if (!type) throw new Error('not served');
      const body = await readFile(join(root, rel));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(Number(process.env.PORT) || 8080);
  console.log(`http://localhost:${server.address().port}/camera`);
}
