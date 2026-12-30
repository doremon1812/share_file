import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const ROOM_NAME_MIN_LEN = 2;
export const ROOM_NAME_MAX_LEN = 32;

export function sanitizeRoomName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeRoomKey(raw) {
  const clean = sanitizeRoomName(raw);
  if (!clean) return '';
  return clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function isValidRoomName(clean) {
  if (clean.length < ROOM_NAME_MIN_LEN || clean.length > ROOM_NAME_MAX_LEN) return false;
  return /^[\p{L}\p{N} _.-]+$/u.test(clean) && /[\p{L}\p{N}]/u.test(clean);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return { salt, hash };
}

function verifyPassword(password, stored) {
  if (!stored || !stored.salt || !stored.hash) return false;
  const derived = crypto.scryptSync(String(password), stored.salt, 32);
  if (derived.length !== stored.hash.length) return false;
  return crypto.timingSafeEqual(derived, stored.hash);
}

function generateCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

export class RoomManager {
  constructor({
    now = () => Date.now(),
    maxRoomPeers = 10,
    roomTtlMs = 0,
    persistFile = null,
  } = {}) {
    this.now = now;
    this.maxRoomPeers = maxRoomPeers;
    this.roomTtlMs = roomTtlMs;
    this.persistFile = persistFile || null;
    this.peers = new Map();
    this.rooms = new Map();
    this.peerRooms = new Map();
    this._loadPersistedRooms();
  }

  _loadPersistedRooms() {
    if (!this.persistFile) return;
    try {
      if (!fs.existsSync(this.persistFile)) return;
      const raw = fs.readFileSync(this.persistFile, 'utf8');
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (!item || typeof item.code !== 'string') continue;
        const clean = sanitizeRoomName(item.code);
        if (!isValidRoomName(clean)) continue;
        const roomId = `code:${normalizeRoomKey(clean)}`;
        let passwordHash = null;
        if (
          item.passwordHash &&
          typeof item.passwordHash.salt === 'string' &&
          typeof item.passwordHash.hash === 'string'
        ) {
          passwordHash = {
            salt: Buffer.from(item.passwordHash.salt, 'hex'),
            hash: Buffer.from(item.passwordHash.hash, 'hex'),
          };
        }
        this.rooms.set(roomId, {
          id: roomId,
          type: 'code',
          code: clean,
          passwordHash,
          peers: new Set(),
          createdAt: Number(item.createdAt) || this.now(),
          emptySince: null,
        });
      }
    } catch {
      // Ignore corrupt/unreadable persist file and start clean
    }
  }

  _savePersistedRooms() {
    if (!this.persistFile) return;
    try {
      const dir = path.dirname(this.persistFile);
      fs.mkdirSync(dir, { recursive: true });
      const data = [];
      for (const room of this.rooms.values()) {
        if (room.type !== 'code') continue;
        data.push({
          code: room.code,
          createdAt: room.createdAt,
          passwordHash: room.passwordHash
            ? {
                salt: room.passwordHash.salt.toString('hex'),
                hash: room.passwordHash.hash.toString('hex'),
              }
            : null,
        });
      }
      fs.writeFileSync(this.persistFile, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // Non-fatal if filesystem is read-only
    }
  }

  addPeer(peer) {
    if (!peer || !peer.id) {
      throw new Error('Peer must have an id');
    }
    this.peers.set(peer.id, { ...peer });
    if (!this.peerRooms.has(peer.id)) {
      this.peerRooms.set(peer.id, new Set());
    }
    return this.peers.get(peer.id);
  }

  getPeer(peerId) {
    return this.peers.get(peerId) || null;
  }

  updatePeerName(peerId, name) {
    const peer = this.peers.get(peerId);
    if (!peer) return null;
    peer.name = name;
    return { ...peer };
  }

  removePeer(peerId) {
    const joined = this.peerRooms.get(peerId);
    const leftRooms = [];

    if (joined) {
      for (const roomId of joined) {
        const room = this.rooms.get(roomId);
        if (!room) continue;
        room.peers.delete(peerId);
        leftRooms.push({
          roomId,
          roomType: room.type,
          code: room.code || undefined,
        });

        if (room.peers.size === 0) {
          if (room.type === 'ip') {
            this.rooms.delete(roomId);
          } else {
            room.emptySince = this.now();
          }
        }
      }
    }

    this.peerRooms.delete(peerId);
    this.peers.delete(peerId);
    return leftRooms;
  }

  joinIpRoom(peerId, ipKey) {
    if (!this.peers.has(peerId)) {
      return { ok: false, error: 'INVALID', message: 'Peer not registered' };
    }
    const key = String(ipKey || '').trim();
    if (!key) {
      return { ok: false, error: 'INVALID', message: 'Invalid IP key' };
    }

    const roomId = `ip:${key}`;
    let room = this.rooms.get(roomId);
    if (!room) {
      room = {
        id: roomId,
        type: 'ip',
        code: null,
        passwordHash: null,
        peers: new Set(),
        createdAt: this.now(),
        emptySince: null,
      };
      this.rooms.set(roomId, room);
    }

    room.peers.add(peerId);
    room.emptySince = null;
    this.peerRooms.get(peerId).add(roomId);

    return { ok: true, roomId };
  }

  createCodeRoom(peerId, password = '', customName = '') {
    if (!this.peers.has(peerId)) {
      return { ok: false, error: 'INVALID', message: 'Peer not registered' };
    }

    this.cleanupExpiredRooms();

    const cleanCustom = sanitizeRoomName(customName);
    let code;
    let roomId;

    if (cleanCustom) {
      if (!isValidRoomName(cleanCustom)) {
        return {
          ok: false,
          error: 'INVALID',
          message: `Room name must be ${ROOM_NAME_MIN_LEN}-${ROOM_NAME_MAX_LEN} characters`,
        };
      }
      const key = normalizeRoomKey(cleanCustom);
      roomId = `code:${key}`;
      if (this.rooms.has(roomId)) {
        return {
          ok: false,
          error: 'ROOM_EXISTS',
          message: 'Room name already exists',
          roomCode: cleanCustom,
        };
      }
      code = cleanCustom;
    } else {
      for (let attempt = 0; attempt < 20; attempt++) {
        code = generateCode();
        roomId = `code:${normalizeRoomKey(code)}`;
        if (!this.rooms.has(roomId)) break;
      }
    }

    const hasPassword = typeof password === 'string' && password.length > 0;
    const room = {
      id: roomId,
      type: 'code',
      code,
      passwordHash: hasPassword ? hashPassword(password) : null,
      peers: new Set([peerId]),
      createdAt: this.now(),
      emptySince: null,
    };

    this.rooms.set(roomId, room);
    this.peerRooms.get(peerId).add(roomId);
    this._savePersistedRooms();

    return { ok: true, code, roomId, hasPassword };
  }

  joinCodeRoom(peerId, code, password = '') {
    if (!this.peers.has(peerId)) {
      return { ok: false, error: 'INVALID', message: 'Peer not registered' };
    }

    this.cleanupExpiredRooms();

    const clean = sanitizeRoomName(code);
    if (!isValidRoomName(clean)) {
      return { ok: false, error: 'INVALID', message: 'Invalid room name or code' };
    }

    const roomId = `code:${normalizeRoomKey(clean)}`;
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, error: 'ROOM_NOT_FOUND', message: 'Room not found' };
    }

    if (room.peers.has(peerId)) {
      return {
        ok: true,
        code: room.code,
        roomId,
        hasPassword: Boolean(room.passwordHash),
        alreadyJoined: true,
      };
    }

    if (room.peers.size >= this.maxRoomPeers) {
      return { ok: false, error: 'ROOM_FULL', message: 'Room is full' };
    }

    if (room.passwordHash) {
      if (typeof password !== 'string' || password.length === 0) {
        return { ok: false, error: 'BAD_PASSWORD', message: 'Password required' };
      }
      if (!verifyPassword(password, room.passwordHash)) {
        return { ok: false, error: 'BAD_PASSWORD', message: 'Incorrect password' };
      }
    }

    room.peers.add(peerId);
    room.emptySince = null;
    this.peerRooms.get(peerId).add(roomId);

    return {
      ok: true,
      code: room.code,
      roomId,
      hasPassword: Boolean(room.passwordHash),
      alreadyJoined: false,
    };
  }

  leaveCodeRoom(peerId, code) {
    const clean = sanitizeRoomName(code);
    if (!isValidRoomName(clean)) {
      return { ok: false, error: 'INVALID', message: 'Invalid room name or code' };
    }

    const roomId = `code:${normalizeRoomKey(clean)}`;
    const room = this.rooms.get(roomId);
    const peerSet = this.peerRooms.get(peerId);
    const displayCode = room?.code || clean;

    let wasMember = false;
    if (room && room.peers.has(peerId)) {
      room.peers.delete(peerId);
      wasMember = true;
      if (room.peers.size === 0) {
        room.emptySince = this.now();
      }
    }
    if (peerSet) {
      peerSet.delete(roomId);
    }

    return { ok: true, code: displayCode, roomId, wasMember };
  }

  shareRoom(peerA, peerB) {
    if (!peerA || !peerB || peerA === peerB) return false;
    const roomsA = this.peerRooms.get(peerA);
    const roomsB = this.peerRooms.get(peerB);
    if (!roomsA || !roomsB) return false;

    const [smaller, larger] = roomsA.size <= roomsB.size ? [roomsA, roomsB] : [roomsB, roomsA];
    for (const roomId of smaller) {
      if (larger.has(roomId)) return true;
    }
    return false;
  }

  getPeerRooms(peerId) {
    const set = this.peerRooms.get(peerId);
    return set ? Array.from(set) : [];
  }

  getRoomPeers(roomId, excludePeerId = null) {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    const result = [];
    for (const id of room.peers) {
      if (excludePeerId && id === excludePeerId) continue;
      const peer = this.peers.get(id);
      if (peer) result.push({ ...peer });
    }
    return result;
  }

  getSharedPeerIds(peerId) {
    const joined = this.peerRooms.get(peerId);
    if (!joined) return [];
    const shared = new Set();
    for (const roomId of joined) {
      const room = this.rooms.get(roomId);
      if (!room) continue;
      for (const otherId of room.peers) {
        if (otherId !== peerId) shared.add(otherId);
      }
    }
    return Array.from(shared);
  }

  cleanupExpiredRooms() {
    if (this.roomTtlMs <= 0) return 0;
    const current = this.now();
    let removed = 0;
    for (const [roomId, room] of this.rooms.entries()) {
      if (
        room.type === 'code' &&
        room.peers.size === 0 &&
        room.emptySince !== null &&
        current - room.emptySince >= this.roomTtlMs
      ) {
        this.rooms.delete(roomId);
        removed++;
      }
    }
    if (removed > 0) this._savePersistedRooms();
    return removed;
  }
}
