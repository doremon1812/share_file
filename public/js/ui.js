import { t, getLang } from './i18n.js';
import { formatBytes, formatSpeed, formatEta, copyToClipboard } from './device.js';
import { renderQr, canUseCamera, decodeQrFromImageFile, extractRoomCode, startCameraScanner } from './qr.js';
import { createZipBlob } from './zip.js';

const MAX_ZIP_BYTES = 4 * 1024 * 1024 * 1024; // 4GB
const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const DEVICE_ICONS = {
  desktop: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
  mobile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`,
  tablet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`
};

const FILE_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;

export class UIController {
  constructor(handlers) {
    this.handlers = handlers;
    this.selectedPeerIds = new Set();
    this.filePickerPeerIds = [];
    this.sendModalPeerIds = [];
    this.stagedFiles = [];
    this.activeOffer = null;
    this.offerCountdownTimer = null;
    this.receivedObjectUrls = [];
    this.receivedFiles = [];
    this.stopCamera = null;
    this.currentCreatedCode = null;
    this.peerElements = new Map(); // peerId -> DOM refs
    this.dragDepth = 0;

    this._cacheElements();
    this._bindEvents();
  }

  _cacheElements() {
    this.el = {
      wsDot: document.getElementById('ws-status-dot'),
      wsText: document.getElementById('ws-status-text'),
      myNameText: document.getElementById('my-name-text'),
      youDeviceName: document.getElementById('you-device-name'),
      youDeviceSub: document.getElementById('you-device-sub'),
      btnRename: document.getElementById('btn-rename'),
      btnRooms: document.getElementById('btn-rooms'),
      roomCountBadge: document.getElementById('room-count-badge'),
      btnLang: document.getElementById('btn-lang'),
      langLabel: document.getElementById('lang-label'),
      btnTheme: document.getElementById('btn-theme'),
      iconSun: document.getElementById('icon-sun'),
      iconMoon: document.getElementById('icon-moon'),
      activeRoomsBar: document.getElementById('active-rooms-bar'),
      emptyState: document.getElementById('empty-state'),
      peersGrid: document.getElementById('peers-grid'),
      dropBanner: document.getElementById('drop-banner'),
      filePicker: document.getElementById('file-picker'),
      toastContainer: document.getElementById('toast-container'),

      // Rename modal
      modalRename: document.getElementById('modal-rename'),
      formRename: document.getElementById('form-rename'),
      inputRename: document.getElementById('input-rename'),

      // Room modal
      modalRoom: document.getElementById('modal-room'),
      tabBtnCreate: document.getElementById('tab-btn-create'),
      tabBtnJoin: document.getElementById('tab-btn-join'),
      tabCreate: document.getElementById('tab-create'),
      tabJoin: document.getElementById('tab-join'),
      formCreateRoom: document.getElementById('form-create-room'),
      inputCreateName: document.getElementById('input-create-name'),
      inputCreatePassword: document.getElementById('input-create-password'),
      createdRoomView: document.getElementById('created-room-view'),
      createdRoomCode: document.getElementById('created-room-code'),
      createdRoomLock: document.getElementById('created-room-lock'),
      roomQrCanvas: document.getElementById('room-qr-canvas'),
      btnCopyCode: document.getElementById('btn-copy-code'),
      btnCopyLink: document.getElementById('btn-copy-link'),
      btnShareLink: document.getElementById('btn-share-link'),
      btnCreateAnother: document.getElementById('btn-create-another'),
      formJoinRoom: document.getElementById('form-join-room'),
      inputJoinCode: document.getElementById('input-join-code'),
      inputJoinPassword: document.getElementById('input-join-password'),
      btnScanCamera: document.getElementById('btn-scan-camera'),
      btnUploadQr: document.getElementById('btn-upload-qr'),
      inputQrFile: document.getElementById('input-qr-file'),
      cameraPreviewBox: document.getElementById('camera-preview-box'),
      qrVideo: document.getElementById('qr-video'),
      btnStopCamera: document.getElementById('btn-stop-camera'),
      modalActiveRooms: document.getElementById('modal-active-rooms'),

      // Send files (drag & drop) modal
      modalSendFiles: document.getElementById('modal-send-files'),
      sendFilesTitle: document.getElementById('send-files-title'),
      sendDropzone: document.getElementById('send-dropzone'),
      sendFilesList: document.getElementById('send-files-list'),
      btnClearStaged: document.getElementById('btn-clear-staged'),
      btnConfirmSendFiles: document.getElementById('btn-confirm-send-files'),

      // Offer & Received modals
      modalOffer: document.getElementById('modal-offer'),
      offerTitle: document.getElementById('offer-title'),
      offerSummary: document.getElementById('offer-summary'),
      offerFileList: document.getElementById('offer-file-list'),
      offerCountdown: document.getElementById('offer-countdown'),
      btnOfferAccept: document.getElementById('btn-offer-accept'),
      btnOfferDecline: document.getElementById('btn-offer-decline'),
      modalReceived: document.getElementById('modal-received'),
      receivedTitle: document.getElementById('received-title'),
      receivedFileList: document.getElementById('received-file-list'),
      btnShareReceived: document.getElementById('btn-share-received'),
      btnDownloadSingle: document.getElementById('btn-download-single'),
      btnDownloadZip: document.getElementById('btn-download-zip')
    };
  }

  _bindEvents() {
    // Modal close buttons & backdrop clicks
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => this.closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop && backdrop.id !== 'modal-offer') {
          this.closeModal(backdrop.id);
        }
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        let closedAny = false;
        ['modal-rename', 'modal-room', 'modal-send-files', 'modal-received'].forEach((id) => {
          const el = document.getElementById(id);
          if (el && !el.classList.contains('hidden')) {
            this.closeModal(id);
            closedAny = true;
          }
        });
        if (!closedAny && this.selectedPeerIds.size > 0) {
          this.clearSelection();
        }
      }
    });

    // Header actions
    this.el.btnRename.addEventListener('click', () => {
      this.el.inputRename.value = this.el.myNameText.textContent || '';
      this.openModal('modal-rename');
      setTimeout(() => this.el.inputRename.select(), 40);
    });

    this.el.formRename.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.el.inputRename.value.trim();
      if (!name) {
        this.showToast(t('errNameEmpty'), true);
        return;
      }
      this.handlers.onRename?.(name);
      this.closeModal('modal-rename');
    });

    this.el.btnRooms.addEventListener('click', () => this.openRoomModal('create'));
    this.el.btnTheme.addEventListener('click', () => this.handlers.onToggleTheme?.());
    this.el.btnLang.addEventListener('click', () => this.handlers.onToggleLang?.());

    // File picker
    this.el.filePicker.addEventListener('change', () => {
      if (this.el.filePicker.files?.length) {
        if (!this.el.modalSendFiles.classList.contains('hidden')) {
          this._addStagedFiles(this.el.filePicker.files);
        } else if (this.filePickerPeerIds.length) {
          this.handlers.onSendFiles?.([...this.filePickerPeerIds], this.el.filePicker.files);
        }
      }
      this.el.filePicker.value = '';
      this.filePickerPeerIds = [];
    });

    // Send files modal (drag & drop + click + paste)
    this.el.sendDropzone.addEventListener('click', () => {
      this.el.filePicker.click();
    });

    this.el.sendDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.el.filePicker.click();
      }
    });

    const onModalDragOver = (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.el.sendDropzone.classList.add('drag-over');
    };

    const onModalDragLeave = (e) => {
      if (!this.el.modalSendFiles.contains(e.relatedTarget)) {
        this.el.sendDropzone.classList.remove('drag-over');
      }
    };

    const onModalDrop = (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.el.sendDropzone.classList.remove('drag-over');
      this.dragDepth = 0;
      this._updateGlobalDragState(false);
      if (e.dataTransfer?.files?.length) {
        this._addStagedFiles(e.dataTransfer.files);
      }
    };

    this.el.modalSendFiles.addEventListener('dragover', onModalDragOver);
    this.el.modalSendFiles.addEventListener('dragleave', onModalDragLeave);
    this.el.modalSendFiles.addEventListener('drop', onModalDrop);

    window.addEventListener('paste', (e) => {
      if (this.el.modalSendFiles.classList.contains('hidden')) return;
      const files = e.clipboardData?.files;
      if (files && files.length) {
        e.preventDefault();
        this._addStagedFiles(files);
      }
    });

    this.el.btnClearStaged.addEventListener('click', () => {
      this.stagedFiles = [];
      this._renderStagedFiles();
    });

    this.el.btnConfirmSendFiles.addEventListener('click', () => {
      if (!this.stagedFiles.length || !this.sendModalPeerIds.length) return;
      const targets = [...this.sendModalPeerIds];
      const files = [...this.stagedFiles];
      this.closeModal('modal-send-files');
      this.handlers.onSendFiles?.(targets, files);
    });

    // Room modal tabs
    this.el.tabBtnCreate.addEventListener('click', () => this._switchRoomTab('create'));
    this.el.tabBtnJoin.addEventListener('click', () => this._switchRoomTab('join'));

    this.el.formCreateRoom.addEventListener('submit', (e) => {
      e.preventDefault();
      const customName = this.el.inputCreateName.value.trim();
      if (customName && (customName.length < 2 || customName.length > 32)) {
        this.showToast(t('errInvalidCode'), true);
        return;
      }
      const password = this.el.inputCreatePassword.value;
      this.handlers.onCreateRoom?.(customName, password);
    });

    this.el.btnCreateAnother.addEventListener('click', () => {
      this.el.createdRoomView.classList.add('hidden');
      this.el.formCreateRoom.classList.remove('hidden');
      this.el.inputCreateName.value = '';
      this.el.inputCreatePassword.value = '';
    });

    this.el.btnCopyCode.addEventListener('click', async () => {
      if (!this.currentCreatedCode) return;
      await copyToClipboard(this.currentCreatedCode);
      this.showToast(t('copied'));
    });

    this.el.btnCopyLink.addEventListener('click', async () => {
      if (!this.currentCreatedCode) return;
      const link = `${location.origin}/?room=${encodeURIComponent(this.currentCreatedCode)}`;
      await copyToClipboard(link);
      this.showToast(t('copied'));
    });

    if (typeof navigator.share === 'function') {
      this.el.btnShareLink.classList.remove('hidden');
      this.el.btnShareLink.addEventListener('click', () => {
        if (!this.currentCreatedCode) return;
        const link = `${location.origin}/?room=${encodeURIComponent(this.currentCreatedCode)}`;
        navigator.share({
          title: t('appTitle'),
          text: `${t('roomBadge', { code: this.currentCreatedCode })}`,
          url: link
        }).catch(() => {});
      });
    }

    this.el.formJoinRoom.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = this.el.inputJoinCode.value.trim();
      if (code.length < 2 || code.length > 32) {
        this.showToast(t('errInvalidCode'), true);
        return;
      }
      const password = this.el.inputJoinPassword.value;
      this.handlers.onJoinRoom?.(code, password);
    });

    // QR camera / image upload
    if (canUseCamera()) {
      this.el.btnScanCamera.classList.remove('hidden');
      this.el.btnScanCamera.addEventListener('click', () => this._startQrCamera());
    }
    this.el.btnStopCamera.addEventListener('click', () => this._stopQrCamera());

    this.el.btnUploadQr.addEventListener('click', () => this.el.inputQrFile.click());
    this.el.inputQrFile.addEventListener('change', async () => {
      const file = this.el.inputQrFile.files?.[0];
      this.el.inputQrFile.value = '';
      if (!file) return;
      this.showToast(t('qrScanning'));
      try {
        const raw = await decodeQrFromImageFile(file);
        const code = extractRoomCode(raw);
        if (!code) {
          this.showToast(t('qrNotFound'), true);
          return;
        }
        this.el.inputJoinCode.value = code;
        this.handlers.onJoinRoom?.(code, this.el.inputJoinPassword.value);
      } catch {
        this.showToast(t('qrNotFound'), true);
      }
    });

    // Offer actions
    this.el.btnOfferAccept.addEventListener('click', () => {
      const offer = this.activeOffer;
      this.clearIncomingOffer();
      offer?.accept();
    });

    this.el.btnOfferDecline.addEventListener('click', () => {
      const offer = this.activeOffer;
      this.clearIncomingOffer();
      offer?.decline();
    });

    // Native Share / Save (great for iOS Photos & Files)
    this.el.btnShareReceived.addEventListener('click', async () => {
      if (!this.receivedFiles.length || typeof navigator.share !== 'function') return;
      try {
        const shareFiles = this.receivedFiles.map(
          (f) => new File([f.blob], f.name, { type: f.mime || 'application/octet-stream' })
        );
        if (navigator.canShare && navigator.canShare({ files: shareFiles })) {
          await navigator.share({ files: shareFiles, title: t('appTitle') });
        }
      } catch {}
    });

    // ZIP download
    this.el.btnDownloadZip.addEventListener('click', async () => {
      if (!this.receivedFiles.length) return;
      const btn = this.el.btnDownloadZip;
      btn.disabled = true;
      btn.textContent = t('buildingZip');
      try {
        const zipBlob = await createZipBlob(this.receivedFiles.map((f) => ({ name: f.name, blob: f.blob })));
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pairdrop-files-${Date.now()}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } finally {
        btn.disabled = false;
        btn.textContent = t('downloadAllZip');
      }
    });

    // Global drag & drop
    window.addEventListener('dragenter', (e) => {
      if (!this._hasFiles(e)) return;
      if (!this.el.modalSendFiles.classList.contains('hidden')) return;
      e.preventDefault();
      this.dragDepth++;
      this._updateGlobalDragState(true);
    });

    window.addEventListener('dragover', (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
    });

    window.addEventListener('dragleave', (e) => {
      if (!this._hasFiles(e)) return;
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) this._updateGlobalDragState(false);
    });

    window.addEventListener('drop', (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
      this.dragDepth = 0;
      this._updateGlobalDragState(false);
      if (!this.el.modalSendFiles.classList.contains('hidden')) return;
      if (e.target.closest('.peer-card')) return; // handled by peer card
      const files = e.dataTransfer?.files;
      if (files && files.length) {
        this.handlers.onGlobalDropFiles?.(files, Array.from(this.selectedPeerIds));
      }
    });
  }

  _hasFiles(e) {
    return Boolean(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  }

  _updateGlobalDragState(active) {
    const count = this.peerElements.size;
    if (!active) {
      this.el.dropBanner.classList.add('hidden');
      this.peerElements.forEach(({ card }) => card.classList.remove('drag-highlight'));
      return;
    }

    if (count === 0) {
      this.el.dropBanner.textContent = t('toastNoPeers');
    } else if (this.selectedPeerIds.size > 0) {
      this.el.dropBanner.textContent = t('dropOverlaySelected', { count: this.selectedPeerIds.size });
    } else if (count === 1) {
      const first = this.peerElements.values().next().value;
      this.el.dropBanner.textContent = t('dropOverlaySingle', { name: first.nameEl.textContent });
    } else {
      this.el.dropBanner.textContent = t('dropOverlayMulti');
    }
    this.el.dropBanner.classList.remove('hidden');
    this.peerElements.forEach(({ card }) => card.classList.add('drag-highlight'));
  }

  togglePeerSelection(peerId) {
    if (!this.peerElements.has(peerId)) return;
    if (this.selectedPeerIds.has(peerId)) {
      this.selectedPeerIds.delete(peerId);
    } else {
      this.selectedPeerIds.add(peerId);
    }
    this._syncSelectionUI();
  }

  clearSelection() {
    this.selectedPeerIds.clear();
    this._syncSelectionUI();
  }

  _syncSelectionUI() {
    for (const [id, refs] of this.peerElements.entries()) {
      const isSelected = this.selectedPeerIds.has(id);
      refs.card.classList.toggle('selected', isSelected);
      refs.card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    }
  }

  setMyInfo({ name, browser, os }) {
    this.el.myNameText.textContent = name;
    this.el.youDeviceName.textContent = name;
    this.el.youDeviceSub.textContent = `${browser} • ${os}`;
  }

  setWsStatus(status) {
    this.el.wsDot.className = `status-dot status-${status}`;
    const key = status === 'connected'
      ? 'statusConnected'
      : status === 'reconnecting'
        ? 'statusReconnecting'
        : 'statusDisconnected';
    this.el.wsText.textContent = t(key);
  }

  setThemeUI(theme) {
    const isDark = theme === 'dark';
    this.el.iconSun.classList.toggle('hidden', !isDark);
    this.el.iconMoon.classList.toggle('hidden', isDark);
  }

  setLangUI() {
    this.el.langLabel.textContent = getLang().toUpperCase();
  }

  renderActiveRooms(rooms) {
    // rooms: Array<{ code, hasPassword }>
    const count = rooms.length;
    this.el.roomCountBadge.textContent = String(count);
    this.el.roomCountBadge.classList.toggle('hidden', count === 0);

    const buildChips = (container) => {
      container.innerHTML = '';
      if (!count) {
        container.classList.add('hidden');
        return;
      }
      container.classList.remove('hidden');
      rooms.forEach((room) => {
        const chip = document.createElement('div');
        chip.className = 'room-chip';

        const labelBtn = document.createElement('button');
        labelBtn.type = 'button';
        labelBtn.className = 'room-chip-btn';
        labelBtn.textContent = `${t('roomBadge', { code: room.code })}${room.hasPassword ? ' 🔒' : ''}`;
        labelBtn.addEventListener('click', () => {
          this.showCreatedRoom(room.code, room.hasPassword);
          this.openRoomModal('create');
        });

        const leaveBtn = document.createElement('button');
        leaveBtn.type = 'button';
        leaveBtn.className = 'room-chip-leave';
        leaveBtn.title = t('leaveRoom', { code: room.code });
        leaveBtn.setAttribute('aria-label', t('leaveRoom', { code: room.code }));
        leaveBtn.textContent = '×';
        leaveBtn.addEventListener('click', () => this.handlers.onLeaveRoom?.(room.code));

        chip.append(labelBtn, leaveBtn);
        container.appendChild(chip);
      });
    };

    buildChips(this.el.activeRoomsBar);
    buildChips(this.el.modalActiveRooms);
  }

  renderPeers(peersMap) {
    const ids = new Set(peersMap.keys());
    // Remove departed peers
    for (const [id, refs] of this.peerElements.entries()) {
      if (!ids.has(id)) {
        refs.card.remove();
        this.peerElements.delete(id);
        this.selectedPeerIds.delete(id);
      }
    }

    // Add or update peers
    for (const [id, peer] of peersMap.entries()) {
      let refs = this.peerElements.get(id);
      if (!refs) {
        refs = this._createPeerCard(peer);
        this.peerElements.set(id, refs);
        this.el.peersGrid.appendChild(refs.card);
      }
      this._updatePeerCard(refs, peer);
    }

    this.el.emptyState.classList.toggle('hidden', peersMap.size > 0);
    this.el.peersGrid.classList.toggle('multi-peers', peersMap.size >= 2);
    this._syncSelectionUI();
  }

  _createPeerCard(peer) {
    const card = document.createElement('article');
    card.className = 'peer-card';
    card.dataset.peerId = peer.id;
    card.title = t('peerClickHint');

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'peer-select-badge';
    selectBtn.title = t('toggleSelectPeer');
    selectBtn.setAttribute('aria-label', t('toggleSelectPeer'));
    selectBtn.textContent = '✓';
    selectBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePeerSelection(peer.id);
    });

    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'peer-avatar-wrap';

    const avatar = document.createElement('div');
    avatar.className = 'peer-avatar';
    avatar.innerHTML = DEVICE_ICONS[peer.deviceType] || DEVICE_ICONS.desktop;

    const svgNS = 'http://www.w3.org/2000/svg';
    const ring = document.createElementNS(svgNS, 'svg');
    ring.setAttribute('class', 'progress-ring hidden');
    ring.setAttribute('viewBox', '0 0 66 66');
    const bgCircle = document.createElementNS(svgNS, 'circle');
    bgCircle.setAttribute('class', 'ring-bg');
    bgCircle.setAttribute('cx', '33');
    bgCircle.setAttribute('cy', '33');
    bgCircle.setAttribute('r', String(RING_RADIUS));
    const fgCircle = document.createElementNS(svgNS, 'circle');
    fgCircle.setAttribute('class', 'ring-fg');
    fgCircle.setAttribute('cx', '33');
    fgCircle.setAttribute('cy', '33');
    fgCircle.setAttribute('r', String(RING_RADIUS));
    fgCircle.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
    fgCircle.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
    ring.append(bgCircle, fgCircle);

    avatarWrap.append(avatar, ring);

    const nameEl = document.createElement('div');
    nameEl.className = 'peer-name';

    const subEl = document.createElement('div');
    subEl.className = 'peer-sub';

    const badgesEl = document.createElement('div');
    badgesEl.className = 'peer-badges';

    const progressBox = document.createElement('div');
    progressBox.className = 'peer-progress-box hidden';

    const progressText = document.createElement('div');
    const progressBar = document.createElement('div');
    progressBar.className = 'peer-progress-bar';
    const progressFill = document.createElement('div');
    progressFill.className = 'peer-progress-fill';
    progressBar.appendChild(progressFill);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'peer-cancel-btn';
    cancelBtn.textContent = t('cancel');
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onCancelTransfer?.(peer.id);
    });

    progressBox.append(progressText, progressBar, cancelBtn);
    card.append(selectBtn, avatarWrap, nameEl, subEl, badgesEl, progressBox);

    // Click -> Shift+Click (PC) or Long-press (Phone) or Checkbox button toggles multi-select;
    // Normal tap/click sends files to selected group if inside it, else to this peer only
    let longPressTimer = null;
    let longPressed = false;

    card.addEventListener('touchstart', (e) => {
      if (e.target.closest('.peer-select-badge') || e.target.closest('.peer-cancel-btn')) return;
      longPressed = false;
      longPressTimer = setTimeout(() => {
        longPressed = true;
        this.togglePeerSelection(peer.id);
        if (typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(18); } catch {}
        }
      }, 420);
    }, { passive: true });

    const cancelLongPress = () => {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    };
    card.addEventListener('touchend', cancelLongPress);
    card.addEventListener('touchmove', cancelLongPress);
    card.addEventListener('touchcancel', cancelLongPress);

    card.addEventListener('click', (e) => {
      if (longPressed) {
        longPressed = false;
        e.preventDefault();
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        this.togglePeerSelection(peer.id);
        return;
      }
      const targets = this.selectedPeerIds.has(peer.id)
        ? Array.from(this.selectedPeerIds)
        : [peer.id];
      const isDesktop = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
      if (isDesktop) {
        this.openSendFilesModal(targets, nameEl.textContent);
      } else {
        this.filePickerPeerIds = targets;
        this.el.filePicker.click();
      }
    });

    // Drag & drop directly onto peer card
    card.addEventListener('dragover', (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      card.classList.add('drop-target');
    });

    card.addEventListener('dragleave', () => {
      card.classList.remove('drop-target');
    });

    card.addEventListener('drop', (e) => {
      if (!this._hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      card.classList.remove('drop-target');
      this.dragDepth = 0;
      this._updateGlobalDragState(false);
      if (e.dataTransfer?.files?.length) {
        const targets = this.selectedPeerIds.has(peer.id)
          ? Array.from(this.selectedPeerIds)
          : [peer.id];
        this.handlers.onSendFiles?.(targets, e.dataTransfer.files);
      }
    });

    const refs = {
      card,
      nameEl,
      subEl,
      badgesEl,
      ring,
      fgCircle,
      progressBox,
      progressText,
      progressFill,
      cancelBtn
    };
    return refs;
  }

  _updatePeerCard(refs, peer) {
    refs.nameEl.textContent = peer.name;
    refs.subEl.textContent = `${peer.browser} • ${peer.os}`;
    refs.cancelBtn.textContent = t('cancel');

    refs.badgesEl.innerHTML = '';
    const seenRooms = new Set();
    for (const r of peer.rooms.values()) {
      const label = r.roomType === 'code' && r.code
        ? t('roomBadge', { code: r.code })
        : t('lanBadge');
      if (seenRooms.has(label)) continue;
      seenRooms.add(label);
      const b = document.createElement('span');
      b.className = `badge ${r.roomType === 'code' ? 'badge-room' : 'badge-lan'}`;
      b.textContent = label;
      refs.badgesEl.appendChild(b);
    }

    const tr = peer.transport || 'connecting';
    const tb = document.createElement('span');
    tb.className = `badge badge-${tr.toLowerCase()}`;
    tb.textContent = tr === 'connecting' ? '...' : tr;
    refs.badgesEl.appendChild(tb);
  }

  updatePeerProgress(peerId, progress) {
    const refs = this.peerElements.get(peerId);
    if (!refs) return;

    if (!progress) {
      refs.ring.classList.add('hidden');
      refs.progressBox.classList.add('hidden');
      return;
    }

    refs.ring.classList.remove('hidden');
    refs.progressBox.classList.remove('hidden');

    const pct = Math.max(0, Math.min(100, progress.percent || 0));
    const offset = RING_CIRCUMFERENCE * (1 - pct / 100);
    refs.fgCircle.setAttribute('stroke-dashoffset', String(offset));
    refs.progressFill.style.width = `${pct}%`;

    if (progress.status === 'waiting') {
      refs.progressText.textContent = t('waitingAccept', { name: refs.nameEl.textContent });
    } else {
      refs.progressText.textContent = t('transferProgress', {
        percent: pct,
        speed: formatSpeed(progress.speed),
        eta: formatEta(progress.eta)
      });
    }
  }

  openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
    if (id === 'modal-room') {
      this._stopQrCamera();
    } else if (id === 'modal-received') {
      this._revokeReceivedUrls();
    } else if (id === 'modal-send-files') {
      this.stagedFiles = [];
      this.sendModalPeerIds = [];
      this.el.sendDropzone.classList.remove('drag-over');
      this._renderStagedFiles();
    }
  }

  openSendFilesModal(peerIds, singleName) {
    this.sendModalPeerIds = Array.isArray(peerIds) ? [...peerIds] : [peerIds];
    this.stagedFiles = [];
    if (this.sendModalPeerIds.length > 1) {
      this.el.sendFilesTitle.textContent = t('sendFilesMultiTitle', { count: this.sendModalPeerIds.length });
    } else {
      const name = singleName || this.peerElements.get(this.sendModalPeerIds[0])?.nameEl.textContent || 'Peer';
      this.el.sendFilesTitle.textContent = t('sendFilesTitle', { name });
    }
    this._renderStagedFiles();
    this.openModal('modal-send-files');
  }

  _addStagedFiles(fileList) {
    for (const f of Array.from(fileList || [])) {
      if (f && typeof f.size === 'number') {
        this.stagedFiles.push(f);
      }
    }
    this._renderStagedFiles();
  }

  _renderStagedFiles() {
    const list = this.el.sendFilesList;
    list.innerHTML = '';
    const count = this.stagedFiles.length;
    list.classList.toggle('hidden', count === 0);
    this.el.btnClearStaged.classList.toggle('hidden', count === 0);
    this.el.btnConfirmSendFiles.disabled = count === 0;

    if (count === 0) {
      this.el.btnConfirmSendFiles.textContent = t('sendFiles');
      return;
    }

    let total = 0;
    this.stagedFiles.forEach((f, idx) => {
      total += f.size;
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'file-list-name';
      name.textContent = f.name;
      const size = document.createElement('span');
      size.className = 'file-list-size';
      size.textContent = formatBytes(f.size);
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'file-list-remove';
      rmBtn.textContent = '×';
      rmBtn.setAttribute('aria-label', t('cancel'));
      rmBtn.addEventListener('click', () => {
        this.stagedFiles.splice(idx, 1);
        this._renderStagedFiles();
      });
      li.append(name, size, rmBtn);
      list.appendChild(li);
    });

    this.el.btnConfirmSendFiles.textContent = t('sendFilesCount', {
      count,
      size: formatBytes(total)
    });
  }

  openRoomModal(tab = 'create') {
    this._switchRoomTab(tab);
    this.openModal('modal-room');
  }

  _switchRoomTab(tab) {
    const isCreate = tab === 'create';
    this.el.tabBtnCreate.classList.toggle('active', isCreate);
    this.el.tabBtnJoin.classList.toggle('active', !isCreate);
    this.el.tabCreate.classList.toggle('hidden', !isCreate);
    this.el.tabJoin.classList.toggle('hidden', isCreate);
    if (isCreate) {
      this._stopQrCamera();
    }
  }

  showCreatedRoom(code, hasPassword) {
    this.currentCreatedCode = code;
    this.el.formCreateRoom.classList.add('hidden');
    this.el.createdRoomView.classList.remove('hidden');
    this.el.createdRoomCode.textContent = code;
    this.el.createdRoomLock.classList.toggle('hidden', !hasPassword);
    const link = `${location.origin}/?room=${encodeURIComponent(code)}`;
    renderQr(this.el.roomQrCanvas, link);
  }

  promptRoomPassword(code) {
    this.openRoomModal('join');
    if (code) this.el.inputJoinCode.value = code;
    this.el.inputJoinPassword.value = '';
    setTimeout(() => this.el.inputJoinPassword.focus(), 50);
  }

  async _startQrCamera() {
    this._stopQrCamera();
    this.el.cameraPreviewBox.classList.remove('hidden');
    this.stopCamera = await startCameraScanner(
      this.el.qrVideo,
      (code) => {
        this._stopQrCamera();
        this.el.inputJoinCode.value = code;
        this.handlers.onJoinRoom?.(code, this.el.inputJoinPassword.value);
      },
      () => {
        this._stopQrCamera();
        this.showToast(t('qrCameraError'), true);
      }
    );
  }

  _stopQrCamera() {
    if (this.stopCamera) {
      this.stopCamera();
      this.stopCamera = null;
    }
    this.el.cameraPreviewBox.classList.add('hidden');
  }

  showIncomingOffer(peerName, offer) {
    this.clearIncomingOffer();
    this.activeOffer = offer;

    this.el.offerTitle.textContent = t('incomingOfferTitle', { name: peerName });
    this.el.offerSummary.textContent = t('incomingOfferSummary', {
      count: offer.files.length,
      size: formatBytes(offer.total)
    });

    this.el.offerFileList.innerHTML = '';
    offer.files.forEach((f) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'file-list-name';
      name.textContent = f.name;
      const size = document.createElement('span');
      size.className = 'file-list-size';
      size.textContent = formatBytes(f.size);
      li.append(name, size);
      this.el.offerFileList.appendChild(li);
    });

    let remaining = 60;
    this.el.offerCountdown.textContent = t('autoDeclineHint', { sec: remaining });
    this.offerCountdownTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(this.offerCountdownTimer);
        return;
      }
      this.el.offerCountdown.textContent = t('autoDeclineHint', { sec: remaining });
    }, 1000);

    this.openModal('modal-offer');
  }

  clearIncomingOffer(tid) {
    if (tid && this.activeOffer && this.activeOffer.tid !== tid) return;
    clearInterval(this.offerCountdownTimer);
    this.offerCountdownTimer = null;
    this.activeOffer = null;
    this.closeModal('modal-offer');
  }

  showReceivedFiles(peerName, files) {
    this._revokeReceivedUrls();
    this.receivedFiles = files;

    this.el.receivedTitle.textContent = t('receivedFilesTitle', { name: peerName });
    this.el.receivedFileList.innerHTML = '';

    let totalSize = 0;
    files.forEach((f) => {
      totalSize += f.size;
      const url = URL.createObjectURL(f.blob);
      this.receivedObjectUrls.push(url);

      const item = document.createElement('div');
      item.className = 'received-item';

      if (f.mime && f.mime.startsWith('image/')) {
        const img = document.createElement('img');
        img.className = 'received-thumb';
        img.src = url;
        img.alt = f.name;
        item.appendChild(img);
      } else {
        const icon = document.createElement('div');
        icon.className = 'received-icon';
        icon.innerHTML = FILE_ICON;
        item.appendChild(icon);
      }

      const info = document.createElement('div');
      info.className = 'received-info';
      const nameEl = document.createElement('div');
      nameEl.className = 'received-name';
      nameEl.textContent = f.name;
      const sizeEl = document.createElement('div');
      sizeEl.className = 'received-size';
      sizeEl.textContent = formatBytes(f.size);
      info.append(nameEl, sizeEl);

      const dlBtn = document.createElement('a');
      dlBtn.className = 'btn btn-primary btn-sm received-dl-btn';
      dlBtn.href = url;
      dlBtn.download = f.name;
      dlBtn.textContent = t('download');

      item.append(info, dlBtn);
      this.el.receivedFileList.appendChild(item);
    });

    // Primary footer Download button when receiving a single file (extra clear on iOS)
    if (files.length === 1 && this.receivedObjectUrls[0]) {
      this.el.btnDownloadSingle.href = this.receivedObjectUrls[0];
      this.el.btnDownloadSingle.download = files[0].name;
      this.el.btnDownloadSingle.textContent = t('download');
      this.el.btnDownloadSingle.classList.remove('hidden');
    } else {
      this.el.btnDownloadSingle.classList.add('hidden');
    }

    // Show native Share/Save button on iOS/mobile when file sharing is supported
    let canNativeShare = false;
    if (typeof navigator.canShare === 'function' && files.length > 0 && totalSize < 250 * 1024 * 1024) {
      try {
        const probe = files.map((f) => new File([f.blob], f.name, { type: f.mime || 'application/octet-stream' }));
        canNativeShare = navigator.canShare({ files: probe });
      } catch {
        canNativeShare = false;
      }
    }
    this.el.btnShareReceived.classList.toggle('hidden', !canNativeShare);
    this.el.btnShareReceived.textContent = t('saveOrShare');

    const showZip = files.length >= 2 && totalSize < MAX_ZIP_BYTES;
    this.el.btnDownloadZip.classList.toggle('hidden', !showZip);
    this.el.btnDownloadZip.textContent = t('downloadAllZip');

    this.openModal('modal-received');
  }

  _revokeReceivedUrls() {
    this.receivedObjectUrls.forEach((u) => URL.revokeObjectURL(u));
    this.receivedObjectUrls = [];
    this.receivedFiles = [];
  }

  showToast(message, isError = false) {
    const toast = document.createElement('div');
    toast.className = `toast ${isError ? 'toast-error' : ''}`;
    toast.textContent = message;
    this.el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s';
      setTimeout(() => toast.remove(), 260);
    }, 3400);
  }
}
