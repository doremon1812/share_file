const FALLBACK_TIMEOUT_MS = 15000;
const DRAIN_TIMEOUT_MS = 15000;
const BUFFER_LOW_THRESHOLD = 1024 * 1024; // 1MB
const BUFFER_HIGH_WATER = 4 * 1024 * 1024; // 4MB

export class PeerSession {
  constructor({
    peerId,
    myId,
    roomId,
    iceServers,
    relayEnabled,
    signaling,
    onMessage,
    onStateChange,
    onFallbackRelay
  }) {
    this.peerId = peerId;
    this.myId = myId;
    this.roomId = roomId;
    this.iceServers = iceServers || [];
    this.relayEnabled = Boolean(relayEnabled);
    this.signaling = signaling;
    this.onMessage = onMessage;
    this.onStateChange = onStateChange;
    this.onFallbackRelay = onFallbackRelay;

    this.isInitiator = this.myId < this.peerId;
    this.mode = 'webrtc'; // 'webrtc' | 'relay'
    this.transport = 'connecting'; // 'connecting' | 'P2P' | 'TURN' | 'Relay'
    this.state = 'connecting'; // 'connecting' | 'open' | 'closed'

    this.pc = null;
    this.dc = null;
    this.pendingCandidates = [];
    this.iceRestarted = false;
    this.fallbackTimer = null;
    this.openResolvers = [];
    this.closed = false;

    this._init();
  }

  get maxChunkSize() {
    return this.mode === 'relay' ? 32 * 1024 : 64 * 1024;
  }

  get bufferedAmount() {
    if (this.mode === 'relay') {
      return this.signaling.bufferedAmount;
    }
    return this.dc ? this.dc.bufferedAmount : 0;
  }

  get highWaterMark() {
    return BUFFER_HIGH_WATER;
  }

  _init() {
    if (typeof RTCPeerConnection === 'undefined') {
      if (this.relayEnabled) {
        this._activateRelay(true);
      } else {
        this._setState('closed', 'connecting');
      }
      return;
    }

    try {
      this.pc = new RTCPeerConnection({ iceServers: this.iceServers });
    } catch {
      if (this.relayEnabled) {
        this._activateRelay(true);
      } else {
        this._setState('closed', 'connecting');
      }
      return;
    }

    this.pc.onicecandidate = (event) => {
      if (this.closed || this.mode !== 'webrtc') return;
      if (event.candidate) {
        this.signaling.send({
          type: 'signal',
          to: this.peerId,
          roomId: this.roomId,
          data: { candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate }
        });
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      if (this.closed || this.mode !== 'webrtc' || !this.pc) return;
      const st = this.pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
        this._detectTransportType();
      } else if (st === 'failed') {
        this._handleIceFailure();
      } else if (st === 'disconnected') {
        this._armFallbackTimer();
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.closed || this.mode !== 'webrtc' || !this.pc) return;
      if (this.pc.connectionState === 'failed') {
        this._handleIceFailure();
      }
    };

    if (this.isInitiator) {
      const dc = this.pc.createDataChannel('data', { ordered: true });
      this._setupDataChannel(dc);
      this._createAndSendOffer(false);
    } else {
      this.pc.ondatachannel = (event) => {
        if (this.closed || this.mode !== 'webrtc') return;
        this._setupDataChannel(event.channel);
      };
    }

    // Safety timer: if P2P cannot connect within 15s, fall back to Relay if enabled
    this._armFallbackTimer();
  }

  async _createAndSendOffer(iceRestart) {
    if (this.closed || !this.pc || this.mode !== 'webrtc') return;
    try {
      const offer = await this.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (this.closed || !this.pc) return;
      await this.pc.setLocalDescription(offer);
      this.signaling.send({
        type: 'signal',
        to: this.peerId,
        roomId: this.roomId,
        data: { sdp: this.pc.localDescription }
      });
    } catch {
      this._handleIceFailure();
    }
  }

  _setupDataChannel(dc) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    try {
      dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;
    } catch {}

    dc.onopen = () => {
      if (this.closed || this.mode !== 'webrtc') return;
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
      this._setState('open', this.transport === 'connecting' ? 'P2P' : this.transport);
      this._detectTransportType();
    };

    dc.onmessage = (event) => {
      if (this.closed || this.mode !== 'webrtc') return;
      this.onMessage?.(this.peerId, event.data);
    };

    dc.onclose = () => {
      if (this.closed || this.mode !== 'webrtc') return;
      if (this.relayEnabled) {
        this._activateRelay(true);
      } else {
        this._setState('closed', this.transport);
      }
    };

    dc.onerror = () => {
      if (this.closed || this.mode !== 'webrtc') return;
      this._armFallbackTimer();
    };
  }

  async handleSignal(data) {
    if (this.closed || this.mode !== 'webrtc' || !this.pc || !data) return;

    try {
      if (data.sdp) {
        const desc = new RTCSessionDescription(data.sdp);
        const isOffer = desc.type === 'offer';
        if (isOffer && this.pc.signalingState !== 'stable') {
          if (this.isInitiator) {
            // Impolite peer ignores colliding offer
            return;
          }
          await this.pc.setLocalDescription({ type: 'rollback' });
        }
        await this.pc.setRemoteDescription(desc);
        await this._flushPendingCandidates();

        if (isOffer) {
          const answer = await this.pc.createAnswer();
          if (this.closed || !this.pc) return;
          await this.pc.setLocalDescription(answer);
          this.signaling.send({
            type: 'signal',
            to: this.peerId,
            roomId: this.roomId,
            data: { sdp: this.pc.localDescription }
          });
        }
      } else if (data.candidate) {
        const candidate = new RTCIceCandidate(data.candidate);
        if (this.pc.remoteDescription && this.pc.remoteDescription.type) {
          await this.pc.addIceCandidate(candidate);
        } else {
          this.pendingCandidates.push(candidate);
        }
      }
    } catch {
      // Ignore transient signaling errors
    }
  }

  async _flushPendingCandidates() {
    if (!this.pc || !this.pendingCandidates.length) return;
    const list = this.pendingCandidates.splice(0);
    for (const c of list) {
      try {
        await this.pc.addIceCandidate(c);
      } catch {}
    }
  }

  async _detectTransportType() {
    if (!this.pc || this.mode !== 'webrtc') return;
    try {
      const stats = await this.pc.getStats();
      let selectedPair = null;
      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId) {
          selectedPair = stats.get(report.selectedCandidatePairId);
        }
      });
      if (!selectedPair) {
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
            selectedPair = report;
          }
        });
      }
      if (selectedPair) {
        const local = stats.get(selectedPair.localCandidateId);
        const remote = stats.get(selectedPair.remoteCandidateId);
        const isTurn = local?.candidateType === 'relay' || remote?.candidateType === 'relay';
        const label = isTurn ? 'TURN' : 'P2P';
        if (this.transport !== label) {
          this._setState(this.state, label);
        }
      }
    } catch {}
  }

  _handleIceFailure() {
    if (this.closed || this.mode !== 'webrtc') return;
    if (!this.iceRestarted && this.pc) {
      this.iceRestarted = true;
      try {
        if (typeof this.pc.restartIce === 'function') {
          this.pc.restartIce();
        }
        if (this.isInitiator) {
          this._createAndSendOffer(true);
        }
      } catch {}
      this._armFallbackTimer();
    } else if (this.relayEnabled) {
      this._activateRelay(true);
    }
  }

  _armFallbackTimer() {
    if (this.fallbackTimer || !this.relayEnabled || this.mode === 'relay' || this.closed) return;
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      if (this.closed || this.mode === 'relay') return;
      if (this.state !== 'open') {
        this._activateRelay(true);
      }
    }, FALLBACK_TIMEOUT_MS);
  }

  _activateRelay(notifyToast) {
    if (this.closed || this.mode === 'relay') return;
    clearTimeout(this.fallbackTimer);
    this.fallbackTimer = null;
    this._closeWebRTC();

    this.mode = 'relay';
    this._setState('open', 'Relay');
    if (notifyToast) {
      this.onFallbackRelay?.(this.peerId);
    }
  }

  handleRelayJson(payload) {
    if (this.closed) return;
    if (this.mode !== 'relay' && this.relayEnabled) {
      this._activateRelay(false);
    }
    this.onMessage?.(this.peerId, JSON.stringify(payload));
  }

  handleRelayBinary(buffer) {
    if (this.closed) return;
    if (this.mode !== 'relay' && this.relayEnabled) {
      this._activateRelay(false);
    }
    this.onMessage?.(this.peerId, buffer);
  }

  _setState(state, transport) {
    const changed = this.state !== state || this.transport !== transport;
    this.state = state;
    this.transport = transport;
    if (state === 'open' && this.openResolvers.length) {
      const resolvers = this.openResolvers.splice(0);
      resolvers.forEach((r) => r.resolve());
    } else if (state === 'closed' && this.openResolvers.length) {
      const resolvers = this.openResolvers.splice(0);
      resolvers.forEach((r) => r.reject(new Error('Peer closed')));
    }
    if (changed) {
      this.onStateChange?.(this.peerId, { state: this.state, transport: this.transport });
    }
  }

  ensureOpen(timeoutMs = 18000) {
    if (this.state === 'open') return Promise.resolve();
    if (this.closed) return Promise.reject(new Error('Peer closed'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.state === 'open') {
          resolve();
        } else if (this.relayEnabled && !this.closed) {
          this._activateRelay(true);
          resolve();
        } else {
          reject(new Error('Connection timeout'));
        }
      }, timeoutMs);
      this.openResolvers.push({
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  send(data) {
    if (this.closed) throw new Error('Peer closed');
    if (this.mode === 'relay') {
      if (typeof data === 'string') {
        return this.signaling.send({
          type: 'relay',
          to: this.peerId,
          payload: JSON.parse(data)
        });
      }
      return this.signaling.sendBinary(this.peerId, data);
    }

    if (!this.dc || this.dc.readyState !== 'open') {
      if (this.relayEnabled) {
        this._activateRelay(true);
        return this.send(data);
      }
      throw new Error('DataChannel not open');
    }
    this.dc.send(data);
    return true;
  }

  waitForDrain(isCancelled) {
    if (this.bufferedAmount <= BUFFER_LOW_THRESHOLD) return Promise.resolve();
    if (this.mode === 'relay') {
      return new Promise((resolve) => {
        const start = Date.now();
        const check = () => {
          if (this.closed || isCancelled?.() || this.bufferedAmount <= BUFFER_LOW_THRESHOLD || Date.now() - start > DRAIN_TIMEOUT_MS) {
            resolve();
            return;
          }
          setTimeout(check, 25);
        };
        check();
      });
    }

    return new Promise((resolve) => {
      const dc = this.dc;
      if (!dc || dc.readyState !== 'open') {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(cancelCheck);
        dc.removeEventListener('bufferedamountlow', done);
        dc.removeEventListener('close', done);
        resolve();
      };
      dc.addEventListener('bufferedamountlow', done);
      dc.addEventListener('close', done);
      const cancelCheck = setInterval(() => {
        if (this.closed || isCancelled?.() || dc.bufferedAmount <= BUFFER_LOW_THRESHOLD) {
          done();
        }
      }, 100);
      const timer = setTimeout(done, DRAIN_TIMEOUT_MS);
    });
  }

  _closeWebRTC() {
    if (this.dc) {
      try {
        this.dc.onopen = null;
        this.dc.onmessage = null;
        this.dc.onclose = null;
        this.dc.onerror = null;
        this.dc.close();
      } catch {}
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.onconnectionstatechange = null;
        this.pc.ondatachannel = null;
        this.pc.close();
      } catch {}
      this.pc = null;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.fallbackTimer);
    this.fallbackTimer = null;
    this._closeWebRTC();
    this._setState('closed', this.transport);
  }
}
