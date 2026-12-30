# PairDrop Web

Ứng dụng web chia sẻ file & văn bản ngang hàng (P2P) theo phong cách AirDrop / PairDrop:
- **Tự động phát hiện thiết bị cùng mạng LAN / Wi-Fi** (nhóm theo IP / subnet).
- **Phòng kết nối bằng mã 6 ký tự + QR code** (tùy chọn mật khẩu) để truyền file giữa các thiết bị khác mạng (4G ↔ Wi-Fi, khác văn phòng).
- **Truyền trực tiếp WebRTC DataChannel** và tự động chuyển sang **WebSocket Binary Relay** nếu mạng bị chặn P2P/NAT nghiêm ngặt.

---

## 1. Chạy trong mạng LAN (Windows / macOS / Linux)

Yêu cầu: **Node.js >= 18**.

```bash
npm install
npm start
```

> **Windows PowerShell**: nếu bị chặn `npm.ps1` do ExecutionPolicy, dùng `npm.cmd install` và `npm.cmd start`.

Khi khởi động, server sẽ in ra địa chỉ truy cập local và địa chỉ LAN IPv4 (ví dụ `http://192.168.1.10:3000`). Mở địa chỉ LAN này trên điện thoại và máy tính cùng Wi-Fi để gửi file ngay.

### Chạy test

```bash
npm test
```

---

## 2. Chạy bằng Docker

```bash
docker build -t pairdrop-web .
docker run -d --name pairdrop-web -p 3000:3000 -e TRUST_PROXY=false pairdrop-web
```

Nếu đặt sau reverse proxy (Nginx, Caddy, Cloudflare Tunnel), đặt `-e TRUST_PROXY=true`.

---

## 3. Triển khai lên Internet (Render / Railway / Fly.io)

### Render
Repo đã có sẵn file `render.yaml`:
1. Đẩy mã nguồn lên GitHub.
2. Vào [Render](https://render.com) → **New +** → **Blueprint**, chọn repo.
3. Render tự động cài đặt, cấu hình `TRUST_PROXY=true`, `RELAY_ENABLED=true` và kiểm tra `/healthz`.

### Railway / Fly.io
- Build command: `npm install --omit=dev`
- Start command: `node server.js`
- `TRUST_PROXY` được tự động bật khi phát hiện biến môi trường `RENDER`, `FLY_APP_NAME`, `RAILWAY_ENVIRONMENT`, hoặc `RAILWAY_PROJECT_ID`.

---

## 4. Cấu hình TURN (tùy chọn cho mạng doanh nghiệp / Symmetric NAT)

Mặc định ứng dụng sử dụng STUN công cộng của Google & Cloudflare và có sẵn **WebSocket Relay** làm phương án dự phòng. Nếu muốn tăng tốc độ truyền P2P qua NAT nghiêm ngặt mà không đi qua server ứng dụng, cấu hình thêm TURN (ví dụ `coturn`, Metered, Twilio, Cloudflare Calls) trong `.env`:

```env
TURN_URL=turn:your-turn-server:3478,turns:your-turn-server:5349
TURN_USERNAME=username
TURN_CREDENTIAL=password
```

---

## 5. Lưu ý kỹ thuật quan trọng

- **HTTP trên mạng LAN (Non-Secure Context)**: Khi truy cập bằng `http://192.168.x.x:3000` (không có HTTPS), trình duyệt sẽ không cấp quyền **Camera** (quét QR) hoặc **Clipboard API** nâng cao. Bạn vẫn có thể gửi/nhận file, tạo phòng, nhập mã phòng bình thường; hoặc dùng HTTPS (reverse proxy / mkcert / deploy lên Render) nếu muốn quét QR trực tiếp bằng camera.
- **Giới hạn bộ nhớ trình duyệt (~2 GB)**: Trình duyệt ghép các mảnh file trong RAM (`Blob`) trước khi tải xuống, vì vậy file quá lớn (đặc biệt trên điện thoại) có thể chạm giới hạn bộ nhớ (~1–2 GB tùy thiết bị). Nên chia nhỏ file nếu vượt mức này.
