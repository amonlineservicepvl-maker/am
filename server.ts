import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './api/_lib/backend.js';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR =
  typeof import.meta.dirname === 'string' && import.meta.dirname
    ? import.meta.dirname
    : process.cwd();
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (Boolean(process.env.K_SERVICE) && process.env.npm_lifecycle_event !== 'dev');

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Mount all /api/* routes from the shared Vercel-compatible backend module
  app.use(createApiApp());

  // Frontend Serving (Vite middleware in dev, static dist/ in production)
  const distDir = path.resolve(ROOT_DIR, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const srcEntryPath = path.resolve(ROOT_DIR, 'src', 'main.tsx');
  const shouldServeStatic =
    IS_PRODUCTION ||
    (fs.existsSync(distIndexPath) && !fs.existsSync(srcEntryPath));

  const mountStaticDist = () => {
    if (!fs.existsSync(distIndexPath)) {
      app.get('*', (_req, res) => {
        res
          .status(503)
          .send('Application bundle is building. Please refresh in a few seconds.');
      });
      return;
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  };

  if (shouldServeStatic) {
    mountStaticDist();
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      mountStaticDist();
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
