const NAME_KEY = 'pd.name';
const NAME_COOKIE = 'pd_name';
const DEVICE_ID_KEY = 'pd.deviceId';
const DEVICE_ID_COOKIE = 'pd_did';
const THEME_KEY = 'pd.theme';

function readCookie(name) {
  try {
    if (typeof document === 'undefined' || !document.cookie) return '';
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length)).trim();
      }
    }
  } catch {}
  return '';
}

function writeCookie(name, value) {
  try {
    if (typeof document === 'undefined') return;
    const maxAge = 60 * 60 * 24 * 365; // 1 year
    document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
  } catch {}
}

function hashFingerprint(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
}

function getDeviceLabel(deviceInfo) {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/SM-[A-Z0-9]+|Samsung/i.test(ua)) return 'Samsung';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux';
  return deviceInfo?.os && deviceInfo.os !== 'Unknown OS' ? deviceInfo.os : 'Device';
}

export function detectDevice() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let deviceType = 'desktop';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) {
    deviceType = 'tablet';
  } else if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    deviceType = 'mobile';
  }

  return { deviceType, browser, os };
}

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getSavedName() {
  try {
    const ls = (localStorage.getItem(NAME_KEY) || '').trim();
    if (ls) {
      writeCookie(NAME_COOKIE, ls);
      return ls;
    }
  } catch {}
  const ck = readCookie(NAME_COOKIE);
  if (ck) {
    try {
      localStorage.setItem(NAME_KEY, ck);
    } catch {}
    return ck;
  }
  return '';
}

export function saveName(name) {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return '';
  try {
    localStorage.setItem(NAME_KEY, clean);
  } catch {}
  writeCookie(NAME_COOKIE, clean);
  return clean;
}

export function getOrCreateFixedDeviceName(deviceInfo) {
  const existing = getSavedName();
  if (existing) return existing;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const lang = typeof navigator !== 'undefined' ? (navigator.language || '') : '';
  const cores = typeof navigator !== 'undefined' ? String(navigator.hardwareConcurrency || '') : '';
  const scr = typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : '';
  const tz = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
  })();
  const suffix = hashFingerprint(`${ua}|${lang}|${cores}|${scr}|${tz}`);
  const fixedName = `${getDeviceLabel(deviceInfo)}-${suffix}`;
  return saveName(fixedName);
}

export function getOrCreateDeviceId() {
  try {
    const ls = (localStorage.getItem(DEVICE_ID_KEY) || '').trim();
    if (ls) {
      writeCookie(DEVICE_ID_COOKIE, ls);
      return ls;
    }
  } catch {}
  const ck = readCookie(DEVICE_ID_COOKIE);
  if (ck) {
    try { localStorage.setItem(DEVICE_ID_KEY, ck); } catch {}
    return ck;
  }
  const id = generateId();
  try { localStorage.setItem(DEVICE_ID_KEY, id); } catch {}
  writeCookie(DEVICE_ID_COOKIE, id);
  return id;
}

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function saveTheme(theme) {
  const val = theme === 'dark' ? 'dark' : 'light';
  try {
    localStorage.setItem(THEME_KEY, val);
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', val);
  }
  return val;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / (1024 ** i);
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--';
  if (seconds < 1) return '<1s';
  const s = Math.ceil(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  ta.style.top = '-9999px';
  ta.setAttribute('readonly', '');
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}
