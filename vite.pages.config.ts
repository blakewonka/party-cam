// The camera alone, for GitHub Pages: fixed files without a server, so photos stay on the phone.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'pages',
  base: './', // works under any address, like /party-cam/
  define: { __STANDALONE__: 'true' },
  plugins: [react(), tailwindcss()],
  build: { outDir: '../dist-pages', emptyOutDir: true },
});
