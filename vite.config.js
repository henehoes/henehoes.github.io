// The GitHub Pages build (VITE_DATAMINE=1) gets its own tab title and Bunny Slippers icons (scripts/make-favicon.mjs), and, when
// VITE_GOATCOUNTER (the site code) is set, GoatCounter: its script for visitors with JavaScript, a tracking pixel inside <noscript> for the rest.
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [{
    // `npm run dev` does not run Vercel's api/ functions: serve /api/classicrank here from the same file. The key is read from .env.local on every
    // request (so changing it needs no restart), and only for this function: nothing is exposed to the page.
    name: 'api-dev',
    configureServer(server) {
      const keyFromFile = () => { try { return readFileSync('.env.local', 'utf8').match(/^CLASSICRANK_KEY=(\S+)/m)?.[1]; } catch { return undefined; } };
      server.middlewares.use('/api/classicrank', async (req, res) => {
        const key = keyFromFile(); if (key) process.env.CLASSICRANK_KEY = key;
        const { default: handler } = await server.ssrLoadModule('/api/classicrank.js');
        await handler({ url: req.originalUrl ?? req.url, headers: req.headers, method: req.method }, res);
      });
    },
  }, {
    name: 'pro-tab',
    transformIndexHtml: html => {
      const env = loadEnv(mode, process.cwd());
      if (env.VITE_DATAMINE !== '1') return html;
      const gc = env.VITE_GOATCOUNTER;
      const counter = !gc || mode !== 'production' ? '' : `
    <script data-goatcounter="https://${gc}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
    <noscript><img src="https://${gc}.goatcounter.com/count?p=/" alt="" width="1" height="1" style="position:absolute;left:-9999px"></noscript>
  `;
      return html
        .replace('<title>classic henehoes</title>', '<title>henehoes pro</title>')
        .replace(/href="\/(favicon-32|favicon|apple-touch-icon)\.png"/g, 'href="/pro-$1.png"')
        .replace('</head>', counter + '</head>');
    },
  }],
}));
