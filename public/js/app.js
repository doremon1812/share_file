import { detectDevice, getOrCreateFixedDeviceName, getOrCreateDeviceId, saveName, getSavedTheme, saveTheme } from './device.js';
import { t, getLang, setLang, applyI18n } from './i18n.js';
import { playNotify, playDone, playError } from './sound.js';
import { SignalingClient } from './signaling.js';
import { PeerSession } from './peer.js';
import { TransferManager } from './transfer.js';
import { UIController } from './ui.js';

const SAVED_ROOMS_KEY = 'pd.rooms';

const deviceInfo = detectDevice();
const myDeviceId = getOrCreateDeviceId();
let myId = null;
let myName = getOrCreateFixedDeviceName(deviceInfo);
let iceServers = [];
let relayEnabled = false;

// Active code rooms: code -> { code, roomId, hasPassword, password }
const activeRooms = new Map();
// Saved rooms currently being auto-restored after reconnect/reload: lowercase code -> { code, password }
const autoRestoringRooms = new Map();
// Silent auto-recreate tracking so restoring a room does not pop up the Create Room modal
const silentRecreateCodes = new Set();
// Discovered peers: peerId -> { id, name, deviceType, browser, os, rooms: Map<roomId, {roomType, code}>, transport }
const peers = new Map();
// Active peer transport sessions: peerId -> PeerSession
const sessions = new Map();
// Pending URL ?room=CODE to auto-join after welcome
let pendingUrlRoom = null;

function loadSavedRooms() {
  try {
    let raw = localStorage.getItem(SAVED_ROOMS_KEY);
    if (!raw) {
      // One-time migration from legacy sessionStorage
      raw = sessionStorage.getItem(SAVED_ROOMS_KEY);
      if (raw) {
        localStorage.setItem(SAVED_ROOMS_KEY, raw);
        sessionStorage.removeItem(SAVED_ROOMS_KEY);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedRooms() {
  try {
    const list = Array.from(activeRooms.values()).map((r) => ({
      code: r.code,
      password: r.password || ''
    }));
    localStorage.setItem(SAVED_ROOMS_KEY, JSON.stringify(list));
  } catch {}
}

// Track last submitted password per room code so we can store it on room-created/room-joined
const pendingRoomPasswords = new Map();

// Initialize theme & language
let currentTheme = saveTheme(getSavedTheme());
document.documentElement.lang = getLang();

// Parse ?room=CODE from URL immediately and clean URL
(() => {
  const params = new URLSearchParams(location.search);
  const code = (params.get('room') || '').trim();
  if (code.length >= 2 && code.length <= 32) {
    pendingUrlRoom = code;
    history.replaceState({}, '', location.pathname + location.hash);
  }
})();

// Register Service Worker only on secure origins or localhost
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// UI Controller
const ui = new UIController({
  onRename(name) {
    myName = saveName(name);
    ui.setMyInfo({ name: myName, browser: deviceInfo.browser, os: deviceInfo.os });
    signaling.send({ type: 'update-meta', name: myName });
  },
  onToggleTheme() {
    currentTheme = saveTheme(currentTheme === 'dark' ? 'light' : 'dark');
    ui.setThemeUI(currentTheme);
  },
  onToggleLang() {
    setLang(getLang() === 'vi' ? 'en' : 'vi');
    ui.setLangUI();
    ui.renderPeers(peers);
    ui.renderActiveRooms(Array.from(activeRooms.values()));
    ui.setWsStatus(signaling.isOpen ? 'connected' : 'reconnecting');
  },
  onCreateRoom(name, password) {
    pendingRoomPasswords.set('__CREATE__', password || '');
    signaling.send({ type: 'room-create', name: name || '', password: password || '' });
  },
  onJoinRoom(code, password) {
    const clean = code.trim();
    pendingRoomPasswords.set(clean.toLowerCase(), password || '');
    signaling.send({ type: 'room-join', code: clean, password: password || '' });
  },
  onLeaveRoom(code) {
    signaling.send({ type: 'room-leave', code });
  },
  onSendFiles(peerIds, files) {
    const targets = Array.isArray(peerIds) ? peerIds : [peerIds];
    const fileArray = Array.from(files || []);
    if (!targets.length || !fileArray.length) return;
    if (targets.length > 1) {
      ui.showToast(t('toastSendingMulti', { count: targets.length }));
    }
    for (const pid of targets) {
      transfer.sendFiles(pid, fileArray);
    }
  },
  onCancelTransfer(peerId) {
    transfer.cancelPeerTransfer(peerId);
  },
  onGlobalDropFiles(files, selectedPeerIds = []) {
    if (peers.size === 0) {
      ui.showToast(t('toastNoPeers'), true);
    } else if (selectedPeerIds.length > 0) {
      const fileArray = Array.from(files || []);
      if (selectedPeerIds.length > 1) {
        ui.showToast(t('toastSendingMulti', { count: selectedPeerIds.length }));
      }
      for (const pid of selectedPeerIds) {
        transfer.sendFiles(pid, fileArray);
      }
    } else if (peers.size === 1) {
      const onlyPeerId = peers.keys().next().value;
      transfer.sendFiles(onlyPeerId, files);
    } else {
      ui.showToast(t('toastSelectPeer'));
    }
  }
});

ui.setThemeUI(currentTheme);
ui.setLangUI();
applyI18n();

// Transfer Manager
const transfer = new TransferManager({
  getPeerSession: (peerId) => ensurePeerSession(peerId),
  onIncomingOffer(peerId, offer) {
    const peer = peers.get(peerId);
    playNotify();
    ui.showIncomingOffer(peer?.name || 'Peer', offer);
  },
  onOfferExpired(_peerId, tid) {
    ui.clearIncomingOffer(tid);
  },
  onProgress(peerId, progress) {
    ui.updatePeerProgress(peerId, progress);
  },
  onFilesReceived(peerId, files) {
    const peer = peers.get(peerId);
    playDone();
    ui.showReceivedFiles(peer?.name || 'Peer', files);
  },
  onTransferDone(peerId, _tid, direction) {
    const peer = peers.get(peerId);
    if (direction === 'out') {
      playDone();
      ui.showToast(t('toastTransferDone', { name: peer?.name || 'Peer' }));
    }
  },
  onTransferDeclined(peerId) {
    const peer = peers.get(peerId);
    playError();
    ui.showToast(t('toastTransferDeclined', { name: peer?.name || 'Peer' }), true);
  },
  onTransferCancelled() {
    ui.showToast(t('toastTransferCancelled'));
  }
});

function ensurePeerSession(peerId, preferredRoomId) {
  const existing = sessions.get(peerId);
  if (existing && !existing.closed) return existing;

  const peer = peers.get(peerId);
  if (!peer || !myId) return null;

  const roomId = preferredRoomId || peer.rooms.keys().next().value;
  if (!roomId) return null;

  const session = new PeerSession({
    peerId,
    myId,
    roomId,
    iceServers,
    relayEnabled,
    signaling,
    onMessage: (fromId, data) => transfer.handleMessage(fromId, data),
    onStateChange: (pid, { transport }) => {
      const p = peers.get(pid);
      if (p) {
        p.transport = transport;
        ui.renderPeers(peers);
      }
    },
    onFallbackRelay: (pid) => {
      const p = peers.get(pid);
      ui.showToast(t('toastRelayFallback', { name: p?.name || 'Peer' }));
    }
  });

  sessions.set(peerId, session);
  return session;
}

function addOrUpdatePeer(peerMeta, roomId, roomType, code) {
  if (!peerMeta || peerMeta.id === myId) return;
  let existing = peers.get(peerMeta.id);
  if (!existing) {
    existing = {
      id: peerMeta.id,
      name: peerMeta.name,
      deviceType: peerMeta.deviceType || 'desktop',
      browser: peerMeta.browser || 'Browser',
      os: peerMeta.os || '',
      rooms: new Map(),
      transport: 'connecting'
    };
    peers.set(peerMeta.id, existing);
  } else {
    existing.name = peerMeta.name || existing.name;
    existing.deviceType = peerMeta.deviceType || existing.deviceType;
    existing.browser = peerMeta.browser || existing.browser;
    existing.os = peerMeta.os || existing.os;
  }
  existing.rooms.set(roomId, { roomType, code });
  ensurePeerSession(peerMeta.id, roomId);
}

function removePeerFromRoom(peerId, roomId) {
  const peer = peers.get(peerId);
  if (!peer) return;
  peer.rooms.delete(roomId);
  if (peer.rooms.size === 0) {
    peers.delete(peerId);
    const session = sessions.get(peerId);
    if (session) {
      session.close();
      sessions.delete(peerId);
    }
    transfer.handlePeerLeft(peerId);
  }
}

function resetAllPeers() {
  for (const session of sessions.values()) {
    session.close();
  }
  sessions.clear();
  for (const pid of peers.keys()) {
    transfer.handlePeerLeft(pid);
  }
  peers.clear();
  ui.renderPeers(peers);
}

// Signaling Client
const signaling = new SignalingClient({
  getHelloMeta: () => ({
    deviceId: myDeviceId,
    name: myName || '',
    deviceType: deviceInfo.deviceType,
    browser: deviceInfo.browser,
    os: deviceInfo.os
  }),
  onStatus(status) {
    ui.setWsStatus(status);
    if (status === 'reconnecting' || status === 'disconnected') {
      resetAllPeers();
    }
  },
  onBinary(senderId, chunkBuffer) {
    const session = ensurePeerSession(senderId);
    session?.handleRelayBinary(chunkBuffer);
  },
  onMessage(msg) {
    switch (msg.type) {
      case 'welcome': {
        myId = msg.id;
        myName = myName || msg.name;
        saveName(myName);
        iceServers = Array.isArray(msg.iceServers) ? msg.iceServers : [];
        relayEnabled = Boolean(msg.relay);
        ui.setMyInfo({ name: myName, browser: deviceInfo.browser, os: deviceInfo.os });

        // Rejoin saved code rooms from localStorage on connect/reconnect
        const savedRooms = loadSavedRooms();
        activeRooms.clear();
        autoRestoringRooms.clear();
        ui.renderActiveRooms([]);
        for (const r of savedRooms) {
          if (r.code) {
            const key = r.code.toLowerCase();
            pendingRoomPasswords.set(key, r.password || '');
            autoRestoringRooms.set(key, { code: r.code, password: r.password || '' });
            signaling.send({ type: 'room-join', code: r.code, password: r.password || '' });
          }
        }

        // Auto-join ?room=CODE from URL if present
        if (pendingUrlRoom) {
          const code = pendingUrlRoom;
          pendingUrlRoom = null;
          if (!savedRooms.some((r) => (r.code || '').toLowerCase() === code.toLowerCase())) {
            signaling.send({ type: 'room-join', code, password: '' });
          }
        }
        break;
      }

      case 'peers': {
        const list = Array.isArray(msg.peers) ? msg.peers : [];
        for (const p of list) {
          addOrUpdatePeer(p, msg.roomId, msg.roomType, msg.code);
        }
        ui.renderPeers(peers);
        break;
      }

      case 'peer-joined': {
        addOrUpdatePeer(msg.peer, msg.roomId, msg.roomType, msg.code);
        ui.renderPeers(peers);
        break;
      }

      case 'peer-left': {
        removePeerFromRoom(msg.id, msg.roomId);
        ui.renderPeers(peers);
        break;
      }

      case 'peer-updated': {
        const peer = peers.get(msg.id);
        if (peer && msg.name) {
          peer.name = msg.name;
          ui.renderPeers(peers);
        }
        break;
      }

      case 'room-created': {
        const key = (msg.code || '').toLowerCase();
        const isSilent = silentRecreateCodes.delete(key);
        const pwd = pendingRoomPasswords.get(key) ?? pendingRoomPasswords.get('__CREATE__') ?? '';
        pendingRoomPasswords.delete(key);
        pendingRoomPasswords.delete('__CREATE__');
        activeRooms.set(msg.code, {
          code: msg.code,
          roomId: msg.roomId,
          hasPassword: Boolean(msg.hasPassword),
          password: pwd
        });
        persistSavedRooms();
        ui.renderActiveRooms(Array.from(activeRooms.values()));
        if (!isSilent) {
          ui.showCreatedRoom(msg.code, Boolean(msg.hasPassword));
          ui.showToast(t('toastRoomCreated', { code: msg.code }));
        }
        break;
      }

      case 'room-joined': {
        const key = (msg.code || '').toLowerCase();
        const wasAutoRestoring = autoRestoringRooms.delete(key);
        const pwd = pendingRoomPasswords.get(key) ?? pendingRoomPasswords.get(msg.code) ?? '';
        pendingRoomPasswords.delete(key);
        pendingRoomPasswords.delete(msg.code);
        const already = activeRooms.has(msg.code);
        activeRooms.set(msg.code, {
          code: msg.code,
          roomId: msg.roomId,
          hasPassword: Boolean(msg.hasPassword),
          password: pwd
        });
        persistSavedRooms();
        ui.renderActiveRooms(Array.from(activeRooms.values()));
        if (!already && !wasAutoRestoring) {
          ui.showToast(t('toastRoomJoined', { code: msg.code }));
        }
        if (!wasAutoRestoring) {
          ui.closeModal('modal-room');
        }
        break;
      }

      case 'room-left': {
        activeRooms.delete(msg.code);
        persistSavedRooms();
        ui.renderActiveRooms(Array.from(activeRooms.values()));
        for (const pid of Array.from(peers.keys())) {
          removePeerFromRoom(pid, msg.roomId);
        }
        ui.renderPeers(peers);
        ui.showToast(t('toastRoomLeft', { code: msg.code }));
        break;
      }

      case 'signal': {
        const session = ensurePeerSession(msg.from, msg.roomId);
        session?.handleSignal(msg.data);
        break;
      }

      case 'relay': {
        const session = ensurePeerSession(msg.from);
        session?.handleRelayJson(msg.payload);
        break;
      }

      case 'error': {
        playError();
        switch (msg.code) {
          case 'ROOM_NOT_FOUND': {
            const key = (msg.roomCode || '').toLowerCase();
            const saved = autoRestoringRooms.get(key);
            if (saved) {
              // Server restarted / lost ephemeral state -> silently recreate saved room with same name & password
              autoRestoringRooms.delete(key);
              silentRecreateCodes.add(key);
              pendingRoomPasswords.set(key, saved.password || '');
              signaling.send({
                type: 'room-create',
                name: saved.code,
                password: saved.password || ''
              });
              break;
            }
            if (msg.roomCode) {
              activeRooms.delete(msg.roomCode);
              persistSavedRooms();
            }
            ui.showToast(t('errRoomNotFound', { code: msg.roomCode || '' }), true);
            break;
          }
          case 'ROOM_EXISTS':
            ui.showToast(t('errRoomExists', { code: msg.roomCode || '' }), true);
            break;
          case 'BAD_PASSWORD':
            ui.showToast(t('errBadPassword'), true);
            ui.promptRoomPassword(msg.roomCode || '');
            break;
          case 'ROOM_FULL':
            ui.showToast(t('errRoomFull'), true);
            break;
          case 'RELAY_DISABLED':
            ui.showToast(t('errRelayDisabled'), true);
            break;
          default:
            ui.showToast(msg.message || t('errInvalid'), true);
        }
        break;
      }
    }
  }
});

signaling.connect();
