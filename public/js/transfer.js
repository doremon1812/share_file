import { generateId } from './device.js';

const OFFER_TIMEOUT_MS = 60000;
const ACK_INTERVAL_BYTES = 512 * 1024; // 512KB
const EMA_ALPHA = 0.25;

export class TransferManager {
  constructor({
    getPeerSession,
    onTextReceived,
    onIncomingOffer,
    onOfferExpired,
    onProgress,
    onFilesReceived,
    onTransferDone,
    onTransferDeclined,
    onTransferCancelled
  }) {
    this.getPeerSession = getPeerSession;
    this.onTextReceived = onTextReceived;
    this.onIncomingOffer = onIncomingOffer;
    this.onOfferExpired = onOfferExpired;
    this.onProgress = onProgress;
    this.onFilesReceived = onFilesReceived;
    this.onTransferDone = onTransferDone;
    this.onTransferDeclined = onTransferDeclined;
    this.onTransferCancelled = onTransferCancelled;

    // Per-peer FIFO outgoing queue
    this.queues = new Map();        // peerId -> Array<job>
    this.activeOut = new Map();     // peerId -> active outgoing state
    this.pendingIn = new Map();     // tid -> pending incoming offer
    this.activeIn = new Map();      // peerId -> active incoming state
    this.rafScheduled = new Map();  // peerId -> { rafId, latest }
  }

  async sendText(peerId, text) {
    const session = this.getPeerSession(peerId);
    if (!session) throw new Error('Peer not found');
    await session.ensureOpen();
    session.send(JSON.stringify({
      t: 'text',
      id: generateId(),
      text: String(text)
    }));
  }

  sendFiles(peerId, fileList) {
    const files = Array.from(fileList || []).filter((f) => f && typeof f.size === 'number');
    if (!files.length) return;

    const job = {
      tid: generateId(),
      peerId,
      files,
      total: files.reduce((sum, f) => sum + f.size, 0)
    };

    if (!this.queues.has(peerId)) this.queues.set(peerId, []);
    this.queues.get(peerId).push(job);
    this._processNextOut(peerId);
  }

  async _processNextOut(peerId) {
    if (this.activeOut.has(peerId)) return;
    const queue = this.queues.get(peerId);
    if (!queue || !queue.length) return;

    const job = queue.shift();
    const state = {
      ...job,
      cancelled: false,
      accepted: false,
      resolveDecision: null,
      sentBytes: 0,
      lastSampleTime: performance.now(),
      lastSampleBytes: 0,
      emaSpeed: 0
    };
    this.activeOut.set(peerId, state);

    try {
      const session = this.getPeerSession(peerId);
      if (!session) throw new Error('Peer disconnected');
      await session.ensureOpen();
      if (state.cancelled) return;

      const metaFiles = job.files.map((f, idx) => ({
        fid: String(idx),
        name: f.name,
        size: f.size,
        mime: f.type || 'application/octet-stream'
      }));

      session.send(JSON.stringify({
        t: 'offer',
        tid: job.tid,
        files: metaFiles,
        total: job.total
      }));

      this._emitProgress(peerId, {
        tid: job.tid,
        direction: 'out',
        status: 'waiting',
        bytes: 0,
        total: job.total,
        percent: 0,
        speed: 0,
        eta: 0
      }, true);

      const decision = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve('timeout'), OFFER_TIMEOUT_MS + 5000);
        state.resolveDecision = (res) => {
          clearTimeout(timer);
          resolve(res);
        };
      });

      if (state.cancelled || decision === 'cancel') {
        this._clearProgress(peerId);
        return;
      }

      if (decision !== 'accept') {
        this._clearProgress(peerId);
        this.onTransferDeclined?.(peerId, job.tid);
        return;
      }

      state.accepted = true;
      state.lastSampleTime = performance.now();
      state.lastSampleBytes = 0;

      for (let i = 0; i < job.files.length; i++) {
        if (state.cancelled) break;
        const file = job.files[i];
        const fid = String(i);
        session.send(JSON.stringify({ t: 'file-start', tid: job.tid, fid }));

        let offset = 0;
        while (offset < file.size) {
          if (state.cancelled) break;
          const chunkSize = session.maxChunkSize;
          const end = Math.min(offset + chunkSize, file.size);
          const buf = await file.slice(offset, end).arrayBuffer();
          if (state.cancelled) break;

          if (session.bufferedAmount > session.highWaterMark) {
            await session.waitForDrain(() => state.cancelled);
          }
          if (state.cancelled) break;

          session.send(buf);
          offset = end;
          state.sentBytes += buf.byteLength;
          this._updateSpeedAndEmit(peerId, state, 'out', state.sentBytes, job.total);
        }

        if (state.cancelled) break;
        session.send(JSON.stringify({ t: 'file-end', tid: job.tid, fid }));
      }

      if (!state.cancelled) {
        session.send(JSON.stringify({ t: 'done', tid: job.tid }));
        this._clearProgress(peerId);
        this.onTransferDone?.(peerId, job.tid, 'out');
      }
    } catch {
      this._clearProgress(peerId);
      if (!state.cancelled) {
        this.onTransferCancelled?.(peerId, job.tid);
      }
    } finally {
      if (this.activeOut.get(peerId) === state) {
        this.activeOut.delete(peerId);
      }
      this._processNextOut(peerId);
    }
  }

  handleMessage(peerId, data) {
    if (typeof data === 'string') {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      this._handleControl(peerId, msg);
    } else if (data instanceof ArrayBuffer) {
      this._handleBinaryChunk(peerId, data);
    }
  }

  _handleControl(peerId, msg) {
    switch (msg.t) {
      case 'text':
        this.onTextReceived?.(peerId, msg.text || '');
        break;

      case 'offer': {
        const { tid, files = [], total = 0 } = msg;
        if (!tid) return;
        const timer = setTimeout(() => {
          const pending = this.pendingIn.get(tid);
          if (!pending) return;
          this.pendingIn.delete(tid);
          this._safeSend(peerId, { t: 'decline', tid });
          this.onOfferExpired?.(peerId, tid);
        }, OFFER_TIMEOUT_MS);

        const offer = {
          tid,
          peerId,
          files,
          total,
          timer,
          accept: () => this._acceptOffer(tid),
          decline: () => this._declineOffer(tid)
        };
        this.pendingIn.set(tid, offer);
        this.onIncomingOffer?.(peerId, offer);
        break;
      }

      case 'accept': {
        const out = this.activeOut.get(peerId);
        if (out && out.tid === msg.tid && out.resolveDecision) {
          out.resolveDecision('accept');
        }
        break;
      }

      case 'decline': {
        const out = this.activeOut.get(peerId);
        if (out && out.tid === msg.tid && out.resolveDecision) {
          out.resolveDecision('decline');
        }
        break;
      }

      case 'cancel': {
        const out = this.activeOut.get(peerId);
        if (out && out.tid === msg.tid) {
          out.cancelled = true;
          out.resolveDecision?.('cancel');
          this._clearProgress(peerId);
          this.onTransferCancelled?.(peerId, msg.tid);
        }
        const pending = this.pendingIn.get(msg.tid);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingIn.delete(msg.tid);
          this.onOfferExpired?.(peerId, msg.tid);
        }
        const inc = this.activeIn.get(peerId);
        if (inc && inc.tid === msg.tid) {
          this.activeIn.delete(peerId);
          this._clearProgress(peerId);
          this.onTransferCancelled?.(peerId, msg.tid);
        }
        break;
      }

      case 'file-start': {
        const inc = this.activeIn.get(peerId);
        if (!inc || inc.tid !== msg.tid) return;
        inc.currentMeta = inc.fileMap.get(msg.fid) || { name: 'file', size: 0, mime: 'application/octet-stream' };
        inc.chunks = [];
        break;
      }

      case 'file-end': {
        const inc = this.activeIn.get(peerId);
        if (!inc || inc.tid !== msg.tid || !inc.currentMeta) return;
        const blob = new Blob(inc.chunks, { type: inc.currentMeta.mime || 'application/octet-stream' });
        inc.completedFiles.push({
          name: inc.currentMeta.name,
          size: blob.size,
          mime: inc.currentMeta.mime || 'application/octet-stream',
          blob
        });
        inc.chunks = [];
        inc.currentMeta = null;
        break;
      }

      case 'done': {
        const inc = this.activeIn.get(peerId);
        if (!inc || inc.tid !== msg.tid) return;
        this.activeIn.delete(peerId);
        this._clearProgress(peerId);
        this.onFilesReceived?.(peerId, inc.completedFiles);
        this.onTransferDone?.(peerId, inc.tid, 'in');
        break;
      }

      case 'progress': {
        const out = this.activeOut.get(peerId);
        if (out && out.tid === msg.tid && typeof msg.bytes === 'number') {
          this._updateSpeedAndEmit(peerId, out, 'out', Math.max(out.sentBytes, msg.bytes), out.total);
        }
        break;
      }
    }
  }

  _handleBinaryChunk(peerId, buffer) {
    const inc = this.activeIn.get(peerId);
    if (!inc || !inc.currentMeta) return;
    inc.chunks.push(buffer);
    inc.receivedBytes += buffer.byteLength;

    if (inc.receivedBytes - inc.lastAckBytes >= ACK_INTERVAL_BYTES) {
      inc.lastAckBytes = inc.receivedBytes;
      this._safeSend(peerId, { t: 'progress', tid: inc.tid, bytes: inc.receivedBytes });
    }

    this._updateSpeedAndEmit(peerId, inc, 'in', inc.receivedBytes, inc.total);
  }

  _acceptOffer(tid) {
    const offer = this.pendingIn.get(tid);
    if (!offer) return;
    clearTimeout(offer.timer);
    this.pendingIn.delete(tid);

    const fileMap = new Map();
    offer.files.forEach((f) => fileMap.set(f.fid, f));

    this.activeIn.set(offer.peerId, {
      tid: offer.tid,
      peerId: offer.peerId,
      total: offer.total,
      fileMap,
      currentMeta: null,
      chunks: [],
      completedFiles: [],
      receivedBytes: 0,
      lastAckBytes: 0,
      lastSampleTime: performance.now(),
      lastSampleBytes: 0,
      emaSpeed: 0
    });

    this._safeSend(offer.peerId, { t: 'accept', tid });
    this._emitProgress(offer.peerId, {
      tid,
      direction: 'in',
      status: 'active',
      bytes: 0,
      total: offer.total,
      percent: 0,
      speed: 0,
      eta: 0
    }, true);
  }

  _declineOffer(tid) {
    const offer = this.pendingIn.get(tid);
    if (!offer) return;
    clearTimeout(offer.timer);
    this.pendingIn.delete(tid);
    this._safeSend(offer.peerId, { t: 'decline', tid });
  }

  cancelPeerTransfer(peerId) {
    const out = this.activeOut.get(peerId);
    if (out) {
      out.cancelled = true;
      out.resolveDecision?.('cancel');
      this._safeSend(peerId, { t: 'cancel', tid: out.tid });
      this._clearProgress(peerId);
      this.onTransferCancelled?.(peerId, out.tid);
    }
    const inc = this.activeIn.get(peerId);
    if (inc) {
      this.activeIn.delete(peerId);
      this._safeSend(peerId, { t: 'cancel', tid: inc.tid });
      this._clearProgress(peerId);
      this.onTransferCancelled?.(peerId, inc.tid);
    }
  }

  handlePeerLeft(peerId) {
    this.queues.delete(peerId);
    const out = this.activeOut.get(peerId);
    if (out) {
      out.cancelled = true;
      out.resolveDecision?.('cancel');
      this.activeOut.delete(peerId);
    }
    this.activeIn.delete(peerId);
    for (const [tid, offer] of this.pendingIn.entries()) {
      if (offer.peerId === peerId) {
        clearTimeout(offer.timer);
        this.pendingIn.delete(tid);
        this.onOfferExpired?.(peerId, tid);
      }
    }
    this._clearProgress(peerId);
  }

  _safeSend(peerId, obj) {
    try {
      const session = this.getPeerSession(peerId);
      if (session && session.state === 'open') {
        session.send(JSON.stringify(obj));
      }
    } catch {}
  }

  _updateSpeedAndEmit(peerId, state, direction, bytes, total) {
    const now = performance.now();
    const dt = (now - state.lastSampleTime) / 1000;
    if (dt >= 0.2) {
      const instSpeed = Math.max(0, (bytes - state.lastSampleBytes) / dt);
      state.emaSpeed = state.emaSpeed > 0
        ? (EMA_ALPHA * instSpeed + (1 - EMA_ALPHA) * state.emaSpeed)
        : instSpeed;
      state.lastSampleTime = now;
      state.lastSampleBytes = bytes;
    }

    const percent = total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 100;
    const remaining = Math.max(0, total - bytes);
    const eta = state.emaSpeed > 0 ? remaining / state.emaSpeed : 0;

    this._emitProgress(peerId, {
      tid: state.tid,
      direction,
      status: 'active',
      bytes,
      total,
      percent,
      speed: state.emaSpeed,
      eta
    }, false);
  }

  _emitProgress(peerId, payload, immediate) {
    if (immediate) {
      const existing = this.rafScheduled.get(peerId);
      if (existing) {
        cancelAnimationFrame(existing.rafId);
        this.rafScheduled.delete(peerId);
      }
      this.onProgress?.(peerId, payload);
      return;
    }

    let entry = this.rafScheduled.get(peerId);
    if (entry) {
      entry.latest = payload;
      return;
    }

    entry = { latest: payload, rafId: 0 };
    entry.rafId = requestAnimationFrame(() => {
      const latest = entry.latest;
      this.rafScheduled.delete(peerId);
      this.onProgress?.(peerId, latest);
    });
    this.rafScheduled.set(peerId, entry);
  }

  _clearProgress(peerId) {
    const existing = this.rafScheduled.get(peerId);
    if (existing) {
      cancelAnimationFrame(existing.rafId);
      this.rafScheduled.delete(peerId);
    }
    this.onProgress?.(peerId, null);
  }
}
