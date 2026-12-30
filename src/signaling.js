import { WebSocketServer, WebSocket } from 'ws';
import { buildIceServers } from './config.js';
import { getClientIp, ipGroupKey } from './ip.js';
import { generateId, generateName } from './names.js';
import { RoomManager } from './rooms.js';

const HEARTBEAT_INTERVAL_MS = 30_000;
const CLEANUP_INTERVAL_MS = 60_000;
const JSON_RATE_LIMIT_PER_SEC = 100;
const UUID_BYTE_LENGTH = 36;

function sanitizeName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
}

function sanitizeShort(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const clean = value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
  return clean || fallback;
}

function sendJson(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

export function attachSignaling(server, config) {
  const rooms = new RoomManager({
    maxRoomPeers: config.maxRoomPeers,
    roomTtlMs: config.roomTtlMs,
    persistFile: config.roomsFile || null,
  });

  const sockets = new Map();
  const deviceSockets = new Map(); // deviceId -> { peerId, ws }
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 1024 * 1024,
  });

  function broadcastToRoom(roomId, payload, excludePeerId = null) {
    const members = rooms.getRoomPeers(roomId, excludePeerId);
    const encoded = JSON.stringify(payload);
    for (const member of members) {
      const targetWs = sockets.get(member.id);
      if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        targetWs.send(encoded);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const clientIp = getClientIp(req, config.trustProxy);
    const ipKey = ipGroupKey(clientIp);

    ws.isAlive = true;
    let peerId = null;

    // Soft per-second rate limiter for JSON control messages (binary relay is exempt)
    let rateWindowStart = Date.now();
    let rateCount = 0;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data, isBinary) => {
      ws.isAlive = true;

      if (isBinary) {
        if (!peerId) return;
        if (!config.relayEnabled) {
          sendJson(ws, {
            type: 'error',
            code: 'RELAY_DISABLED',
            message: 'Relay is disabled on this server',
          });
          return;
        }

        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (buf.length < UUID_BYTE_LENGTH) return;

        const targetPeerId = buf.subarray(0, UUID_BYTE_LENGTH).toString('utf8');
        if (!rooms.shareRoom(peerId, targetPeerId)) return;

        const targetWs = sockets.get(targetPeerId);
        if (targetWs && targetWs.readyState === WebSocket.OPEN) {
          const out = Buffer.allocUnsafe(buf.length);
          Buffer.from(peerId, 'utf8').copy(out, 0, 0, UUID_BYTE_LENGTH);
          buf.copy(out, UUID_BYTE_LENGTH, UUID_BYTE_LENGTH);
          targetWs.send(out, { binary: true });
        }
        return;
      }

      // Rate-limit JSON messages
      const now = Date.now();
      if (now - rateWindowStart >= 1000) {
        rateWindowStart = now;
        rateCount = 0;
      }
      rateCount++;
      if (rateCount > JSON_RATE_LIMIT_PER_SEC) {
        sendJson(ws, {
          type: 'error',
          code: 'RATE_LIMITED',
          message: 'Too many messages',
        });
        return;
      }

      let msg;
      try {
        msg = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
      } catch {
        sendJson(ws, { type: 'error', code: 'INVALID', message: 'Invalid JSON' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') {
        sendJson(ws, { type: 'error', code: 'INVALID', message: 'Missing message type' });
        return;
      }

      if (msg.type === 'pong') {
        ws.isAlive = true;
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'hello') {
        if (peerId) return;

        const deviceId = sanitizeShort(msg.deviceId, '');
        // Deduplicate stale/duplicate tab from the exact same deviceId
        if (deviceId && deviceSockets.has(deviceId)) {
          const prev = deviceSockets.get(deviceId);
          deviceSockets.delete(deviceId);
          if (prev && prev.peerId) {
            sockets.delete(prev.peerId);
            const prevLeft = rooms.removePeer(prev.peerId);
            for (const { roomId } of prevLeft) {
              broadcastToRoom(roomId, {
                type: 'peer-left',
                roomId,
                id: prev.peerId,
              });
            }
          }
          if (prev?.ws && prev.ws !== ws && prev.ws.readyState <= WebSocket.OPEN) {
            try { prev.ws.close(4001, 'Replaced by newer session'); } catch {}
          }
        }

        const id = generateId();
        const name = sanitizeName(msg.name) || generateName();
        const peer = rooms.addPeer({
          id,
          name,
          deviceType: sanitizeShort(msg.deviceType, 'desktop'),
          browser: sanitizeShort(msg.browser, ''),
          os: sanitizeShort(msg.os, ''),
        });

        peerId = id;
        ws._deviceId = deviceId;
        sockets.set(peerId, ws);
        if (deviceId) {
          deviceSockets.set(deviceId, { peerId, ws });
        }

        const { roomId: ipRoom } = rooms.joinIpRoom(peerId, ipKey);

        sendJson(ws, {
          type: 'welcome',
          id: peer.id,
          name: peer.name,
          ipRoom,
          iceServers: buildIceServers(config),
          relay: config.relayEnabled,
        });

        sendJson(ws, {
          type: 'peers',
          roomId: ipRoom,
          roomType: 'ip',
          peers: rooms.getRoomPeers(ipRoom, peerId),
        });

        broadcastToRoom(
          ipRoom,
          {
            type: 'peer-joined',
            roomId: ipRoom,
            roomType: 'ip',
            peer,
          },
          peerId
        );
        return;
      }

      if (!peerId) {
        sendJson(ws, {
          type: 'error',
          code: 'INVALID',
          message: 'Must send hello first',
        });
        return;
      }

      switch (msg.type) {
        case 'update-meta': {
          const cleanName = sanitizeName(msg.name);
          if (!cleanName) {
            sendJson(ws, {
              type: 'error',
              code: 'INVALID',
              message: 'Name must be 1-40 characters',
            });
            return;
          }
          rooms.updatePeerName(peerId, cleanName);
          const sharedPeerIds = rooms.getSharedPeerIds(peerId);
          const payload = JSON.stringify({
            type: 'peer-updated',
            id: peerId,
            name: cleanName,
          });
          for (const targetId of sharedPeerIds) {
            const targetWs = sockets.get(targetId);
            if (targetWs && targetWs.readyState === WebSocket.OPEN) {
              targetWs.send(payload);
            }
          }
          break;
        }

        case 'room-create': {
          const password = typeof msg.password === 'string' ? msg.password : '';
          const customName = typeof msg.name === 'string'
            ? msg.name
            : (typeof msg.code === 'string' ? msg.code : '');
          const res = rooms.createCodeRoom(peerId, password, customName);
          if (!res.ok) {
            sendJson(ws, {
              type: 'error',
              code: res.error,
              message: res.message,
              roomCode: res.roomCode,
            });
            return;
          }
          sendJson(ws, {
            type: 'room-created',
            code: res.code,
            roomId: res.roomId,
            hasPassword: res.hasPassword,
          });
          sendJson(ws, {
            type: 'peers',
            roomId: res.roomId,
            roomType: 'code',
            code: res.code,
            peers: [],
          });
          break;
        }

        case 'room-join': {
          const rawCode = typeof msg.code === 'string' ? msg.code.trim() : '';
          const password = typeof msg.password === 'string' ? msg.password : '';
          const res = rooms.joinCodeRoom(peerId, rawCode, password);
          if (!res.ok) {
            sendJson(ws, {
              type: 'error',
              code: res.error,
              message: res.message,
              roomCode: rawCode,
            });
            return;
          }
          sendJson(ws, {
            type: 'room-joined',
            code: res.code,
            roomId: res.roomId,
            hasPassword: res.hasPassword,
          });
          sendJson(ws, {
            type: 'peers',
            roomId: res.roomId,
            roomType: 'code',
            code: res.code,
            peers: rooms.getRoomPeers(res.roomId, peerId),
          });
          if (!res.alreadyJoined) {
            const peer = rooms.getPeer(peerId);
            broadcastToRoom(
              res.roomId,
              {
                type: 'peer-joined',
                roomId: res.roomId,
                roomType: 'code',
                code: res.code,
                peer,
              },
              peerId
            );
          }
          break;
        }

        case 'room-leave': {
          const rawCode = typeof msg.code === 'string' ? msg.code.trim() : '';
          const res = rooms.leaveCodeRoom(peerId, rawCode);
          if (!res.ok) {
            sendJson(ws, {
              type: 'error',
              code: res.error,
              message: res.message,
              roomCode: rawCode,
            });
            return;
          }
          sendJson(ws, {
            type: 'room-left',
            code: res.code,
            roomId: res.roomId,
          });
          if (res.wasMember) {
            broadcastToRoom(
              res.roomId,
              {
                type: 'peer-left',
                roomId: res.roomId,
                id: peerId,
              },
              peerId
            );
          }
          break;
        }

        case 'signal': {
          const to = typeof msg.to === 'string' ? msg.to : '';
          if (!to || !rooms.shareRoom(peerId, to)) return;
          const targetWs = sockets.get(to);
          sendJson(targetWs, {
            type: 'signal',
            from: peerId,
            roomId: msg.roomId,
            data: msg.data,
          });
          break;
        }

        case 'relay': {
          if (!config.relayEnabled) {
            sendJson(ws, {
              type: 'error',
              code: 'RELAY_DISABLED',
              message: 'Relay is disabled on this server',
            });
            return;
          }
          const to = typeof msg.to === 'string' ? msg.to : '';
          if (!to || !rooms.shareRoom(peerId, to)) return;
          const targetWs = sockets.get(to);
          sendJson(targetWs, {
            type: 'relay',
            from: peerId,
            payload: msg.payload,
          });
          break;
        }

        default: {
          sendJson(ws, {
            type: 'error',
            code: 'INVALID',
            message: `Unknown message type: ${msg.type}`,
          });
        }
      }
    });

    ws.on('close', () => {
      if (!peerId) return;
      if (ws._deviceId) {
        const current = deviceSockets.get(ws._deviceId);
        if (current && current.peerId === peerId) {
          deviceSockets.delete(ws._deviceId);
        }
      }
      sockets.delete(peerId);
      const leftRooms = rooms.removePeer(peerId);
      for (const { roomId } of leftRooms) {
        broadcastToRoom(roomId, {
          type: 'peer-left',
          roomId,
          id: peerId,
        });
      }
      peerId = null;
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
        sendJson(ws, { type: 'ping' });
      } catch {
        ws.terminate();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();

  const cleanupTimer = setInterval(() => {
    rooms.cleanupExpiredRooms();
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref();

  wss.on('close', () => {
    clearInterval(heartbeatTimer);
    clearInterval(cleanupTimer);
  });

  function close() {
    clearInterval(heartbeatTimer);
    clearInterval(cleanupTimer);
    for (const ws of wss.clients) {
      ws.terminate();
    }
    return new Promise((resolve) => {
      wss.close(() => resolve());
    });
  }

  return { wss, rooms, close };
}
