import path from 'node:path';

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];

function parseIntEnv(value, fallback, { min = 0 } = {}) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || parsed < min) {
    return fallback;
  }
  return parsed;
}

export function loadConfig(env = process.env) {
  const port = parseIntEnv(env.PORT, 3000, { min: 0 });
  const host = env.HOST || '0.0.0.0';

  const trustProxy =
    env.TRUST_PROXY !== undefined
      ? env.TRUST_PROXY === 'true'
      : Boolean(
          env.RENDER ||
            env.FLY_APP_NAME ||
            env.RAILWAY_ENVIRONMENT ||
            env.RAILWAY_PROJECT_ID
        );

  const stunUrls = env.STUN_URLS
    ? String(env.STUN_URLS)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [...DEFAULT_STUN_URLS];

  const turnUrl = env.TURN_URL ? String(env.TURN_URL).trim() : '';
  const turnUsername = env.TURN_USERNAME ? String(env.TURN_USERNAME) : '';
  const turnCredential = env.TURN_CREDENTIAL ? String(env.TURN_CREDENTIAL) : '';
  const relayEnabled = env.RELAY_ENABLED !== 'false';
  const maxRoomPeers = parseIntEnv(env.MAX_ROOM_PEERS, 10, { min: 2 });
  // 0 = rooms persist indefinitely without expiring when empty
  const roomTtlMs = parseIntEnv(env.ROOM_TTL_MS, 0, { min: 0 });
  const roomsFile =
    env.ROOMS_FILE === 'none' || env.ROOMS_FILE === ''
      ? null
      : env.ROOMS_FILE || path.join(process.cwd(), 'data', 'rooms.json');

  return {
    port,
    host,
    trustProxy,
    stunUrls,
    turnUrl,
    turnUsername,
    turnCredential,
    relayEnabled,
    maxRoomPeers,
    roomTtlMs,
    roomsFile,
  };
}

export function buildIceServers(cfg = {}) {
  const servers = [];

  if (Array.isArray(cfg.stunUrls)) {
    for (const url of cfg.stunUrls) {
      if (url) {
        servers.push({ urls: url });
      }
    }
  }

  if (cfg.turnUrl) {
    const turnUrls = String(cfg.turnUrl)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (turnUrls.length > 0) {
      const entry = {
        urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
      };
      if (cfg.turnUsername) {
        entry.username = cfg.turnUsername;
      }
      if (cfg.turnCredential) {
        entry.credential = cfg.turnCredential;
      }
      servers.push(entry);
    }
  }

  return servers;
}
