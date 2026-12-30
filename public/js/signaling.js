const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class SignalingClient {
  constructor({ getHelloMeta, onMessage, onBinary, onStatus }) {
    this.getHelloMeta = getHelloMeta;
    this.onMessage = onMessage;
    this.onBinary = onBinary;
    this.onStatus = onStatus;

    this.ws = null;
    this.closed = false;
    this.reconnectDelay = 1000;
    this.reconnectTimer = null;

    if (typeof window !== 'undefined') {
      const cleanClose = () => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try { this.ws.close(1000, 'unload'); } catch {}
        }
      };
      window.addEventListener('pagehide', cleanClose);
      window.addEventListener('beforeunload', cleanClose);
    }
  }

  get bufferedAmount() {
    return this.ws ? this.ws.bufferedAmount : 0;
  }

  get isOpen() {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  connect() {
    this.closed = false;
    this._openSocket();
  }

  close() {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.onStatus?.('disconnected');
  }

  _openSocket() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/ws`;

    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      this._scheduleReconnect();
      return;
    }

    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectDelay = 1000;
      this.onStatus?.('connected');
      const meta = this.getHelloMeta();
      this.send({
        type: 'hello',
        deviceId: meta.deviceId || '',
        name: meta.name,
        deviceType: meta.deviceType,
        browser: meta.browser,
        os: meta.os
      });
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      if (typeof event.data === 'string') {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.type === 'ping') {
          this.send({ type: 'pong' });
          return;
        }
        this.onMessage?.(msg);
      } else if (event.data instanceof ArrayBuffer) {
        if (event.data.byteLength < 36) return;
        const headerBytes = new Uint8Array(event.data, 0, 36);
        const senderId = decoder.decode(headerBytes).trim();
        const payload = event.data.slice(36);
        this.onBinary?.(senderId, payload);
      }
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (event.code === 4001) {
        this.closed = true;
        this.onStatus?.('disconnected');
        return;
      }
      if (!this.closed) {
        this.onStatus?.('reconnecting');
        this._scheduleReconnect();
      } else {
        this.onStatus?.('disconnected');
      }
    });

    ws.addEventListener('error', () => {
      // Close event will handle reconnect
    });
  }

  _scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    if (this.closed) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 1.8, 10000);
    this.reconnectTimer = setTimeout(() => this._openSocket(), delay);
  }

  send(obj) {
    if (!this.isOpen) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  sendBinary(targetPeerId, chunkData) {
    if (!this.isOpen) return false;
    const idBytes = encoder.encode(String(targetPeerId));
    if (idBytes.length !== 36) return false;

    const payload = chunkData instanceof ArrayBuffer
      ? new Uint8Array(chunkData)
      : new Uint8Array(chunkData.buffer, chunkData.byteOffset, chunkData.byteLength);

    const frame = new Uint8Array(36 + payload.byteLength);
    frame.set(idBytes, 0);
    frame.set(payload, 36);

    try {
      this.ws.send(frame.buffer);
      return true;
    } catch {
      return false;
    }
  }
}
