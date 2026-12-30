import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createAppServer } from '../server.js';

function createWsClient(url, headers = {}) {
  const ws = new WebSocket(url, { headers });
  const queue = [];
  const waiters = [];

  ws.on('message', (data, isBinary) => {
    const item = isBinary
      ? { binary: true, data: Buffer.isBuffer(data) ? data : Buffer.from(data) }
      : { binary: false, data: JSON.parse(data.toString('utf8')) };
    if (waiters.length > 0) {
      waiters.shift()(item);
    } else {
      queue.push(item);
    }
  });

  function nextMessage(timeoutMs = 2000) {
    if (queue.length > 0) {
      return Promise.resolve(queue.shift());
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onMsg);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error('Timed out waiting for WS message'));
      }, timeoutMs);
      function onMsg(item) {
        clearTimeout(timer);
        resolve(item);
      }
      waiters.push(onMsg);
    });
  }

  async function nextJson(predicate = null, timeoutMs = 2000) {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const remaining = Math.max(50, deadline - Date.now());
      const msg = await nextMessage(remaining);
      if (!msg.binary && (!predicate || predicate(msg.data))) {
        return msg.data;
      }
    }
  }

  function open() {
    return new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
  }

  function sendJson(obj) {
    ws.send(JSON.stringify(obj));
  }

  return { ws, open, sendJson, nextMessage, nextJson };
}

describe('src/signaling.js WebSocket protocol', () => {
  let appServer;

  afterEach(async () => {
    if (appServer) {
      await appServer.close();
      appServer = null;
    }
  });

  async function startServer(customConfig = {}) {
    appServer = createAppServer({ port: 0, trustProxy: true, roomsFile: null, ...customConfig });
    await new Promise((resolve) => appServer.server.listen(0, '127.0.0.1', resolve));
    const { port } = appServer.server.address();
    return `ws://127.0.0.1:${port}/ws`;
  }

  it('handles hello, IP room discovery, update-meta, and disconnect', async () => {
    const wsUrl = await startServer();

    const c1 = createWsClient(wsUrl, { 'x-forwarded-for': '192.168.1.10' });
    const c2 = createWsClient(wsUrl, { 'x-forwarded-for': '192.168.1.20' });
    await Promise.all([c1.open(), c2.open()]);

    c1.sendJson({ type: 'hello', name: 'Laptop A', deviceType: 'desktop' });
    const w1 = await c1.nextJson((m) => m.type === 'welcome');
    assert.equal(w1.id.length, 36);
    assert.equal(w1.name, 'Laptop A');
    assert.equal(w1.ipRoom, 'ip:LAN-private');
    assert.equal(w1.relay, true);
    assert.ok(Array.isArray(w1.iceServers));

    const p1 = await c1.nextJson((m) => m.type === 'peers');
    assert.deepEqual(p1.peers, []);

    c2.sendJson({ type: 'hello', deviceType: 'mobile' });
    const w2 = await c2.nextJson((m) => m.type === 'welcome');
    assert.equal(w2.id.length, 36);
    assert.ok(w2.name.length > 0);

    const p2 = await c2.nextJson((m) => m.type === 'peers');
    assert.equal(p2.peers.length, 1);
    assert.equal(p2.peers[0].id, w1.id);

    const joined = await c1.nextJson((m) => m.type === 'peer-joined');
    assert.equal(joined.peer.id, w2.id);

    // update-meta
    c2.sendJson({ type: 'update-meta', name: 'Phone B' });
    const updated = await c1.nextJson((m) => m.type === 'peer-updated');
    assert.equal(updated.id, w2.id);
    assert.equal(updated.name, 'Phone B');

    // disconnect
    c2.ws.close();
    const left = await c1.nextJson((m) => m.type === 'peer-left');
    assert.equal(left.id, w2.id);
    assert.equal(left.roomId, 'ip:LAN-private');

    c1.ws.close();
  });

  it('supports code rooms, signaling isolation, and binary/JSON relay', async () => {
    const wsUrl = await startServer();

    // Two clients on DIFFERENT public IPs (do NOT share IP room)
    const c1 = createWsClient(wsUrl, { 'x-forwarded-for': '203.0.113.1' });
    const c2 = createWsClient(wsUrl, { 'x-forwarded-for': '198.51.100.2' });
    await Promise.all([c1.open(), c2.open()]);

    c1.sendJson({ type: 'hello', name: 'Alice' });
    const w1 = await c1.nextJson((m) => m.type === 'welcome');
    await c1.nextJson((m) => m.type === 'peers');

    c2.sendJson({ type: 'hello', name: 'Bob' });
    const w2 = await c2.nextJson((m) => m.type === 'welcome');
    await c2.nextJson((m) => m.type === 'peers');

    // Signal should NOT be forwarded before sharing a room
    c1.sendJson({ type: 'signal', to: w2.id, data: { sdp: 'blocked' } });

    // Create password-protected code room
    c1.sendJson({ type: 'room-create', password: 'pass' });
    const created = await c1.nextJson((m) => m.type === 'room-created');
    assert.equal(created.hasPassword, true);
    await c1.nextJson((m) => m.type === 'peers');

    // Wrong password
    c2.sendJson({ type: 'room-join', code: created.code, password: 'nope' });
    const badPw = await c2.nextJson((m) => m.type === 'error');
    assert.equal(badPw.code, 'BAD_PASSWORD');

    // Correct password
    c2.sendJson({ type: 'room-join', code: created.code, password: 'pass' });
    const joined = await c2.nextJson((m) => m.type === 'room-joined');
    assert.equal(joined.roomId, created.roomId);
    const roomPeers = await c2.nextJson((m) => m.type === 'peers');
    assert.equal(roomPeers.peers.length, 1);
    assert.equal(roomPeers.peers[0].id, w1.id);

    const peerJoined = await c1.nextJson((m) => m.type === 'peer-joined');
    assert.equal(peerJoined.peer.id, w2.id);

    // Signal now succeeds
    c1.sendJson({ type: 'signal', to: w2.id, roomId: created.roomId, data: { sdp: 'offer' } });
    const sig = await c2.nextJson((m) => m.type === 'signal');
    assert.equal(sig.from, w1.id);
    assert.deepEqual(sig.data, { sdp: 'offer' });

    // JSON relay
    c1.sendJson({ type: 'relay', to: w2.id, payload: { kind: 'file-meta', name: 'a.txt' } });
    const rel = await c2.nextJson((m) => m.type === 'relay');
    assert.equal(rel.from, w1.id);
    assert.deepEqual(rel.payload, { kind: 'file-meta', name: 'a.txt' });

    // Binary relay: [36-byte targetPeerId][payload] -> [36-byte senderPeerId][payload]
    const body = Buffer.from([1, 2, 3, 4, 5, 250, 255]);
    const frame = Buffer.concat([Buffer.from(w2.id, 'utf8'), body]);
    c1.ws.send(frame, { binary: true });

    const binMsg = await c2.nextMessage();
    assert.equal(binMsg.binary, true);
    assert.equal(binMsg.data.subarray(0, 36).toString('utf8'), w1.id);
    assert.deepEqual(binMsg.data.subarray(36), body);

    // Leave room
    c2.sendJson({ type: 'room-leave', code: created.code });
    const leftAck = await c2.nextJson((m) => m.type === 'room-left');
    assert.equal(leftAck.roomId, created.roomId);
    const peerLeft = await c1.nextJson((m) => m.type === 'peer-left');
    assert.equal(peerLeft.id, w2.id);

    c1.ws.close();
    c2.ws.close();
  });

  it('returns RELAY_DISABLED when relayEnabled is false', async () => {
    const wsUrl = await startServer({ relayEnabled: false });

    const c1 = createWsClient(wsUrl);
    const c2 = createWsClient(wsUrl);
    await Promise.all([c1.open(), c2.open()]);

    c1.sendJson({ type: 'hello', name: 'A' });
    const w1 = await c1.nextJson((m) => m.type === 'welcome');
    assert.equal(w1.relay, false);
    await c1.nextJson((m) => m.type === 'peers');

    c2.sendJson({ type: 'hello', name: 'B' });
    const w2 = await c2.nextJson((m) => m.type === 'welcome');
    await c2.nextJson((m) => m.type === 'peers');
    await c1.nextJson((m) => m.type === 'peer-joined');

    c1.sendJson({ type: 'relay', to: w2.id, payload: { hello: 1 } });
    const err1 = await c1.nextJson((m) => m.type === 'error');
    assert.equal(err1.code, 'RELAY_DISABLED');

    const frame = Buffer.concat([Buffer.from(w2.id, 'utf8'), Buffer.from('abc')]);
    c1.ws.send(frame, { binary: true });
    const err2 = await c1.nextJson((m) => m.type === 'error');
    assert.equal(err2.code, 'RELAY_DISABLED');

    c1.ws.close();
    c2.ws.close();
  });
});
