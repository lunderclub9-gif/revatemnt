import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { attachAuth } from './server/auth';
import { getDb } from './server/db';
import { authRouter } from './server/routes/auth';
import { coreRouter } from './server/routes/core';
import { operationsRouter } from './server/routes/operations';
import { documentsRouter } from './server/routes/documents';
import { contractsRouter } from './server/routes/contracts';
import { adminRouter } from './server/routes/admin';
import { startMonitoringScheduler } from './server/monitor';

const PORT = Number(process.env.REVETEMENT_PORT || process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Initialize database and deterministic reminder scheduler eagerly on boot
getDb();
startMonitoringScheduler();

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

// Basic security headers safe for iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Public health probe (no secrets exposed)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'revetement-erp', timestamp: new Date().toISOString() });
});

app.use(attachAuth);
app.use('/api/auth', authRouter);
app.use('/api', coreRouter);
app.use('/api', operationsRouter);
app.use('/api', documentsRouter);
app.use('/api', contractsRouter);
app.use('/api', adminRouter);

async function start(): Promise<void> {
  if (!isProduction) {
    // Serve Web App Manifest cleanly in dev mode without requiring HMR dev-SW hooks
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json({
        id: '/',
        name: 'REVÊTEMENT — ERP & Compagnon',
        short_name: 'REVÊTEMENT',
        description: 'Plateforme ERP et compagnon mobile pour le traitement de surfaces et revêtements industriels.',
        theme_color: '#080E19',
        background_color: '#080E19',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        lang: 'fr',
        categories: ['business', 'productivity'],
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still injects transport.connect(...) into /@vite/client even when hmr/ws are false,
    // which causes "WebSocket closed without opened." errors in middleware mode behind proxies.
    // Keep all exported client helpers (updateStyle, removeStyle, createHotContext, ErrorOverlay) intact.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('./dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`REVÊTEMENT ERP serveur prêt sur http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Échec démarrage serveur :', err);
  process.exit(1);
});
