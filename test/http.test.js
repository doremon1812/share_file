import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server.js';

describe('server.js HTTP endpoints', () => {
  let appServer;

  afterEach(async () => {
    if (appServer) {
      await appServer.close();
      appServer = null;
    }
  });

  async function startServer(customConfig = {}) {
    appServer = createAppServer({ port: 0, ...customConfig });
    await new Promise((resolve) => appServer.server.listen(0, '127.0.0.1', resolve));
    const { port } = appServer.server.address();
    return `http://127.0.0.1:${port}`;
  }

  it('GET /healthz returns { ok: true }', async () => {
    const baseUrl = await startServer();
    const res = await fetch(`${baseUrl}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  it('GET /api/ice-config returns default STUN + relay flag and optional TURN', async () => {
    const baseUrl = await startServer({
      turnUrl: 'turn:turn.example.com:3478',
      turnUsername: 'u1',
      turnCredential: 'p1',
      relayEnabled: true,
    });
    const res = await fetch(`${baseUrl}/api/ice-config`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.relay, true);
    assert.ok(Array.isArray(body.iceServers));
    assert.ok(body.iceServers.some((s) => s.urls === 'stun:stun.l.google.com:19302'));
    assert.ok(
      body.iceServers.some(
        (s) =>
          s.urls === 'turn:turn.example.com:3478' &&
          s.username === 'u1' &&
          s.credential === 'p1'
      )
    );
  });

  it('serves /vendor/qrcode.js and /vendor/jsQR.js', async () => {
    const baseUrl = await startServer();

    const qrRes = await fetch(`${baseUrl}/vendor/qrcode.js`);
    assert.equal(qrRes.status, 200);
    const qrText = await qrRes.text();
    assert.ok(qrText.includes('qrcode'));

    const jsqrRes = await fetch(`${baseUrl}/vendor/jsQR.js`);
    assert.equal(jsqrRes.status, 200);
    const jsqrText = await jsqrRes.text();
    assert.ok(jsqrText.includes('jsQR'));
  });
});
