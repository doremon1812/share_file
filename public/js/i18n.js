const TRANSLATIONS = {
  vi: {
    appTitle: 'PairDrop VN',
    tagline: 'Chia sẻ file P2P siêu tốc',
    you: 'Bạn',
    renameHint: 'Nhấn để đổi tên thiết bị',
    renameTitle: 'Đổi tên thiết bị',
    renamePlaceholder: 'Nhập tên thiết bị của bạn...',
    save: 'Lưu',
    cancel: 'Hủy',
    close: 'Đóng',
    roomsBtn: 'Phòng / Khác mạng',
    themeToggle: 'Chuyển giao diện Sáng / Tối',
    langToggle: 'Chuyển ngôn ngữ',
    installPwa: 'Cài đặt',
    iosInstallTitle: 'Cài đặt ứng dụng trên iOS',
    iosInstallIntro: 'Cài đặt PairDrop VN ra màn hình chính iPhone / iPad như một ứng dụng độc lập:',
    iosInstallStep1: 'Bấm nút Chia sẻ (ô vuông có mũi tên hướng lên) trên thanh công cụ Safari.',
    iosInstallStep2: 'Kéo xuống và chọn "Thêm vào MH chính" (Add to Home Screen).',
    iosInstallStep3: 'Bấm "Thêm" ở góc trên bên phải để hoàn tất.',
    statusConnected: 'Đã kết nối',
    statusReconnecting: 'Đang kết nối lại...',
    statusDisconnected: 'Mất kết nối',
    scanningTitle: 'Đang tìm thiết bị xung quanh...',
    scanningSubtitle: 'Mở trang này trên thiết bị khác cùng mạng Wi‑Fi / LAN, hoặc tạo phòng để kết nối khác mạng.',
    dropOverlayTitle: 'Thả tệp để gửi ngay',
    dropOverlaySingle: 'Thả để gửi tới {name}',
    dropOverlaySelected: 'Thả để gửi tới {count} máy đã chọn',
    dropOverlayMulti: 'Thả tệp trực tiếp lên thiết bị bạn muốn gửi',
    lanBadge: 'LAN',
    roomBadge: 'Phòng {code}',
    leaveRoom: 'Rời phòng {code}',
    sendFiles: 'Gửi tệp',
    sendFilesTitle: 'Gửi tệp tới {name}',
    sendFilesMultiTitle: 'Gửi tệp tới {count} máy đã chọn',
    sendFilesCount: 'Gửi {count} tệp ({size})',
    dropzoneTitle: 'Kéo thả tệp vào đây',
    dropzoneSubtitle: 'hoặc nhấn để chọn tệp từ máy tính (hỗ trợ nhiều tệp cùng lúc)',
    clearFiles: 'Xóa hết',
    sendText: 'Gửi tin nhắn',
    selectAll: 'Chọn tất cả',
    clearSelection: 'Bỏ chọn',
    toggleSelectPeer: 'Chọn / bỏ chọn máy này',
    selectedCount: 'Đã chọn {count} máy (Nhấn vào máy đã chọn để gửi chung)',
    peerClickHint: 'Nhấn để gửi tệp • Giữ Shift + nhấn để chọn nhiều máy',
    transportConnecting: 'Đang kết nối...',
    transportP2P: 'P2P',
    transportTURN: 'TURN',
    transportRelay: 'Relay',

    // Room modal
    roomModalTitle: 'Phòng kết nối khác mạng',
    tabCreateRoom: 'Tạo phòng',
    tabJoinRoom: 'Tham gia phòng',
    roomNameOptional: 'Tên phòng (không bắt buộc)',
    roomNamePlaceholder: 'VD: Phòng họp 1, nhom-a (để trống để tự tạo mã)',
    roomPasswordOptional: 'Mật khẩu phòng (không bắt buộc)',
    roomPasswordPlaceholder: 'Để trống nếu không đặt mật khẩu',
    createRoomBtn: 'Tạo phòng mới',
    roomCodeLabel: 'Tên / Mã phòng của bạn',
    copyCode: 'Sao chép tên phòng',
    copyLink: 'Sao chép liên kết',
    shareLink: 'Chia sẻ',
    roomProtected: 'Phòng có mật khẩu bảo vệ',
    roomScanHint: 'Quét mã QR hoặc nhập tên/mã phòng trên thiết bị khác',
    joinCodeLabel: 'Tên phòng hoặc mã phòng',
    joinCodePlaceholder: 'VD: Phòng họp 1 hoặc ABC123',
    joinPasswordLabel: 'Mật khẩu (nếu có)',
    joinPasswordPlaceholder: 'Nhập mật khẩu phòng...',
    joinRoomBtn: 'Tham gia phòng',
    qrScanSection: 'Hoặc quét mã QR',
    scanCameraBtn: 'Quét bằng Camera',
    stopCameraBtn: 'Dừng Camera',
    uploadQrBtn: 'Tải ảnh QR',
    qrCameraHint: 'Đưa mã QR vào khung hình...',
    qrScanning: 'Đang đọc mã QR...',
    qrNotFound: 'Không tìm thấy mã QR hợp lệ trong ảnh.',
    qrCameraError: 'Không thể mở camera. Hãy dùng "Tải ảnh QR".',
    activeRoomsTitle: 'Phòng đang tham gia',
    createAnotherRoom: 'Tạo phòng khác',

    // Text modal
    sendTextTitle: 'Gửi tin nhắn tới {name}',
    sendTextMultiTitle: 'Gửi tin nhắn tới {count} máy đã chọn',
    sendTextPlaceholder: 'Nhập tin nhắn hoặc dán liên kết...',
    sendBtn: 'Gửi',
    receivedTextTitle: 'Tin nhắn từ {name}',
    copyText: 'Sao chép',
    copied: 'Đã sao chép!',

    // File offer / transfer / received
    incomingOfferTitle: '{name} muốn gửi tệp',
    incomingOfferSummary: '{count} tệp • Tổng dung lượng {size}',
    accept: 'Chấp nhận',
    decline: 'Từ chối',
    autoDeclineHint: 'Tự động từ chối sau {sec}s',
    sendingTo: 'Đang gửi tới {name}',
    receivingFrom: 'Đang nhận từ {name}',
    waitingAccept: 'Đang chờ {name} chấp nhận...',
    transferProgress: '{percent}% • {speed} • Còn {eta}',
    receivedFilesTitle: 'Đã nhận tệp từ {name}',
    download: 'Tải về',
    saveOrShare: 'Lưu / Chia sẻ',
    downloadAllZip: 'Tải tất cả (.zip)',
    buildingZip: 'Đang nén ZIP...',

    // Toasts & errors
    toastRoomCreated: 'Đã tạo phòng {code}',
    toastRoomJoined: 'Đã tham gia phòng {code}',
    toastRoomLeft: 'Đã rời phòng {code}',
    toastRelayFallback: 'P2P bị chặn — đã chuyển sang chế độ Relay cho {name}',
    toastTextSent: 'Đã gửi tin nhắn tới {name}',
    toastTextSentMulti: 'Đã gửi tin nhắn tới {count} máy',
    toastSendingMulti: 'Đang gửi tệp tới {count} máy...',
    toastTransferDone: 'Hoàn tất truyền tệp với {name}',
    toastTransferDeclined: '{name} đã từ chối nhận tệp',
    toastTransferCancelled: 'Đã hủy truyền tệp',
    toastNoPeers: 'Chưa có thiết bị nào trực tuyến để gửi.',
    toastSelectPeer: 'Có nhiều thiết bị — hãy thả tệp trực tiếp lên thiết bị muốn gửi.',
    errRoomNotFound: 'Không tìm thấy phòng {code}.',
    errRoomExists: 'Tên phòng "{code}" đã tồn tại. Hãy chọn tên khác hoặc tham gia phòng này.',
    errBadPassword: 'Sai mật khẩu phòng. Vui lòng nhập lại.',
    errRoomFull: 'Phòng đã đầy.',
    errRelayDisabled: 'Chế độ Relay đã bị tắt trên máy chủ.',
    errInvalid: 'Yêu cầu không hợp lệ.',
    errGeneric: 'Đã xảy ra lỗi kết nối.',
    errNameEmpty: 'Tên thiết bị không được để trống.',
    errInvalidCode: 'Tên hoặc mã phòng phải từ 2 đến 32 ký tự.'
  },
  en: {
    appTitle: 'PairDrop VN',
    tagline: 'Fast P2P file sharing',
    you: 'You',
    renameHint: 'Click to rename device',
    renameTitle: 'Rename device',
    renamePlaceholder: 'Enter your device name...',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    roomsBtn: 'Rooms / Cross-network',
    themeToggle: 'Toggle Light / Dark theme',
    langToggle: 'Switch language',
    installPwa: 'Install',
    iosInstallTitle: 'Install App on iOS',
    iosInstallIntro: 'Add PairDrop VN to your iPhone / iPad Home Screen as a standalone app:',
    iosInstallStep1: 'Tap the Share button (square with an up arrow) in Safari.',
    iosInstallStep2: 'Scroll down and tap "Add to Home Screen".',
    iosInstallStep3: 'Tap "Add" in the top-right corner to finish.',
    statusConnected: 'Connected',
    statusReconnecting: 'Reconnecting...',
    statusDisconnected: 'Disconnected',
    scanningTitle: 'Looking for nearby devices...',
    scanningSubtitle: 'Open this page on another device on the same Wi‑Fi / LAN, or create a room to connect across networks.',
    dropOverlayTitle: 'Drop files to send',
    dropOverlaySingle: 'Drop to send to {name}',
    dropOverlaySelected: 'Drop to send to {count} selected devices',
    dropOverlayMulti: 'Drop files directly onto a device card',
    lanBadge: 'LAN',
    roomBadge: 'Room {code}',
    leaveRoom: 'Leave room {code}',
    sendFiles: 'Send files',
    sendFilesTitle: 'Send files to {name}',
    sendFilesMultiTitle: 'Send files to {count} selected devices',
    sendFilesCount: 'Send {count} file(s) ({size})',
    dropzoneTitle: 'Drag & drop files here',
    dropzoneSubtitle: 'or click to choose files from your computer (multiple files supported)',
    clearFiles: 'Clear all',
    sendText: 'Send message',
    selectAll: 'Select all',
    clearSelection: 'Clear',
    toggleSelectPeer: 'Select / deselect this device',
    selectedCount: '{count} selected (Click any selected device to send to all)',
    peerClickHint: 'Click to send files • Shift+Click to multi-select',
    transportConnecting: 'Connecting...',
    transportP2P: 'P2P',
    transportTURN: 'TURN',
    transportRelay: 'Relay',

    // Room modal
    roomModalTitle: 'Cross-network Rooms',
    tabCreateRoom: 'Create Room',
    tabJoinRoom: 'Join Room',
    roomNameOptional: 'Room name (optional)',
    roomNamePlaceholder: 'e.g. team-alpha, room-1 (leave blank for random code)',
    roomPasswordOptional: 'Room password (optional)',
    roomPasswordPlaceholder: 'Leave blank for no password',
    createRoomBtn: 'Create New Room',
    roomCodeLabel: 'Your room name / code',
    copyCode: 'Copy room name',
    copyLink: 'Copy invite link',
    shareLink: 'Share',
    roomProtected: 'Password protected room',
    roomScanHint: 'Scan the QR code or enter the room name/code on another device',
    joinCodeLabel: 'Room name or code',
    joinCodePlaceholder: 'e.g. team-alpha or ABC123',
    joinPasswordLabel: 'Password (if required)',
    joinPasswordPlaceholder: 'Enter room password...',
    joinRoomBtn: 'Join Room',
    qrScanSection: 'Or scan a QR code',
    scanCameraBtn: 'Scan with Camera',
    stopCameraBtn: 'Stop Camera',
    uploadQrBtn: 'Upload QR Image',
    qrCameraHint: 'Point camera at a QR code...',
    qrScanning: 'Reading QR code...',
    qrNotFound: 'No valid QR code found in image.',
    qrCameraError: 'Cannot access camera. Try "Upload QR Image" instead.',
    activeRoomsTitle: 'Active rooms',
    createAnotherRoom: 'Create another room',

    // Text modal
    sendTextTitle: 'Send message to {name}',
    sendTextMultiTitle: 'Send message to {count} selected devices',
    sendTextPlaceholder: 'Type a message or paste a link...',
    sendBtn: 'Send',
    receivedTextTitle: 'Message from {name}',
    copyText: 'Copy',
    copied: 'Copied!',

    // File offer / transfer / received
    incomingOfferTitle: '{name} wants to send files',
    incomingOfferSummary: '{count} file(s) • Total {size}',
    accept: 'Accept',
    decline: 'Decline',
    autoDeclineHint: 'Auto-declines in {sec}s',
    sendingTo: 'Sending to {name}',
    receivingFrom: 'Receiving from {name}',
    waitingAccept: 'Waiting for {name} to accept...',
    transferProgress: '{percent}% • {speed} • {eta} left',
    receivedFilesTitle: 'Received files from {name}',
    download: 'Download',
    saveOrShare: 'Save / Share',
    downloadAllZip: 'Download all (.zip)',
    buildingZip: 'Creating ZIP...',

    // Toasts & errors
    toastRoomCreated: 'Created room {code}',
    toastRoomJoined: 'Joined room {code}',
    toastRoomLeft: 'Left room {code}',
    toastRelayFallback: 'P2P blocked — switched to Relay mode for {name}',
    toastTextSent: 'Message sent to {name}',
    toastTextSentMulti: 'Message sent to {count} devices',
    toastSendingMulti: 'Sending files to {count} devices...',
    toastTransferDone: 'Transfer complete with {name}',
    toastTransferDeclined: '{name} declined the transfer',
    toastTransferCancelled: 'Transfer cancelled',
    toastNoPeers: 'No devices online to send to.',
    toastSelectPeer: 'Multiple devices online — drop files onto a specific device.',
    errRoomNotFound: 'Room {code} not found.',
    errRoomExists: 'Room "{code}" already exists. Choose another name or join it.',
    errBadPassword: 'Incorrect room password. Please try again.',
    errRoomFull: 'Room is full.',
    errRelayDisabled: 'Relay fallback is disabled on the server.',
    errInvalid: 'Invalid request.',
    errGeneric: 'Connection error occurred.',
    errNameEmpty: 'Device name cannot be empty.',
    errInvalidCode: 'Room name or code must be 2 to 32 characters.'
  }
};

const LANG_KEY = 'pd.lang';
let currentLang = 'vi';

try {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved === 'vi' || saved === 'en') currentLang = saved;
} catch {}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (lang !== 'vi' && lang !== 'en') return;
  currentLang = lang;
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {}
  document.documentElement.lang = lang;
  applyI18n();
}

export function t(key, params = {}) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.vi;
  let str = dict[key] ?? TRANSLATIONS.vi[key] ?? key;
  for (const [k, v] of Object.entries(params)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

export function applyI18n(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.setAttribute('title', t(key));
  });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria-label');
    if (key) el.setAttribute('aria-label', t(key));
  });
}
