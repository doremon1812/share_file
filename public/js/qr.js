let jsQrPromise = null;

export function renderQr(canvas, text) {
  if (!canvas || typeof window.qrcode !== 'function') return false;
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();

    const count = qr.getModuleCount();
    const quiet = 3;
    const totalModules = count + quiet * 2;
    const size = 220;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    const cell = size / totalModules;
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          const x = Math.floor((c + quiet) * cell);
          const y = Math.floor((r + quiet) * cell);
          const w = Math.ceil((c + quiet + 1) * cell) - x;
          const h = Math.ceil((r + quiet + 1) * cell) - y;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function extractRoomCode(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  try {
    const url = new URL(text);
    const code = url.searchParams.get('room');
    if (code) {
      const clean = code.trim();
      if (clean.length >= 2 && clean.length <= 32) return clean;
    }
    return null;
  } catch {}
  const match = text.match(/[?&]room=([^&#]+)/i);
  if (match) {
    try {
      const decoded = decodeURIComponent(match[1]).trim();
      if (decoded.length >= 2 && decoded.length <= 32) return decoded;
    } catch {}
  }
  if (text.length >= 2 && text.length <= 32 && !/^https?:\/\//i.test(text)) {
    return text;
  }
  return null;
}

export function canUseCamera() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function loadJsQR() {
  if (typeof window.jsQR === 'function') return Promise.resolve(window.jsQR);
  if (jsQrPromise) return jsQrPromise;

  jsQrPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/jsQR.js';
    script.async = true;
    script.onload = () => {
      if (typeof window.jsQR === 'function') {
        resolve(window.jsQR);
      } else {
        reject(new Error('jsQR failed to initialize'));
      }
    };
    script.onerror = () => {
      jsQrPromise = null;
      reject(new Error('Failed to load /vendor/jsQR.js'));
    };
    document.head.appendChild(script);
  });
  return jsQrPromise;
}

async function getBarcodeDetector() {
  if (typeof window.BarcodeDetector !== 'function') return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (formats.includes('qr_code')) {
      return new window.BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch {}
  return null;
}

export async function decodeQrFromImageFile(file) {
  const bitmap = await loadImageSource(file);
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (typeof bitmap.close === 'function') bitmap.close();

  const detector = await getBarcodeDetector();
  if (detector) {
    try {
      const results = await detector.detect(canvas);
      if (results && results.length && results[0].rawValue) {
        return results[0].rawValue;
      }
    } catch {}
  }

  const jsQR = await loadJsQR();
  const imgData = ctx.getImageData(0, 0, w, h);
  const result = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
  return result ? result.data : null;
}

function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file);
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image'));
    };
    img.src = url;
  });
}

export async function startCameraScanner(videoEl, onCode, onError) {
  let stream = null;
  let stopped = false;
  let timer = null;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    if (stopped) {
      stop();
      return stop;
    }
    videoEl.srcObject = stream;
    videoEl.setAttribute('playsinline', '');
    await videoEl.play();
  } catch (err) {
    stop();
    onError?.(err);
    return stop;
  }

  const detector = await getBarcodeDetector();
  let jsQR = null;
  if (!detector) {
    try {
      jsQR = await loadJsQR();
    } catch (err) {
      stop();
      onError?.(err);
      return stop;
    }
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const scanFrame = async () => {
    if (stopped) return;
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
      try {
        let raw = null;
        if (detector) {
          const found = await detector.detect(videoEl);
          if (found && found.length) raw = found[0].rawValue;
        } else if (jsQR) {
          const w = Math.min(videoEl.videoWidth, 640);
          const h = Math.round((videoEl.videoHeight / videoEl.videoWidth) * w);
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(videoEl, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (decoded) raw = decoded.data;
        }
        if (raw) {
          const code = extractRoomCode(raw);
          if (code) {
            stop();
            onCode(code);
            return;
          }
        }
      } catch {}
    }
    timer = setTimeout(scanFrame, 220);
  };

  scanFrame();
  return stop;
}
