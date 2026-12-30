import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { loadConfig, buildIceServers } from './src/config.js';
import { attachSignaling } from './src/signaling.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createAppServer(customConfig = {}) {
  const config = { ...loadConfig(), ...customConfig };
  const app = express();

  if (config.trustProxy) {
    app.set('trust proxy', true);
  }

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/ice-config', (_req, res) => {
    res.json({
      iceServers: buildIceServers(config),
      relay: config.relayEnabled,
    });
  });

  app.get('/vendor/qrcode.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'qrcode-generator', 'qrcode.js'));
  });

  app.get('/vendor/jsQR.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'jsqr', 'dist', 'jsQR.js'));
  });

  const publicDir = path.join(__dirname, 'public');
  app.use(
    express.static(publicDir, {
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html') || path.basename(filePath) === 'sw.js') {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  const server = http.createServer(app);
  const signaling = attachSignaling(server, config);

  async function close() {
    await signaling.close();
    await new Promise((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  return { app, server, config, signaling, close };
}

function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const { server, config } = createAppServer();
  server.listen(config.port, config.host, () => {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : config.port;
    console.log(`PairDrop Web running:`);
    console.log(`  Local:   http://localhost:${port}`);
    for (const ip of getLanIpv4Addresses()) {
      console.log(`  Network: http://${ip}:${port}`);
    }
  });
}
