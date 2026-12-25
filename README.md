# NView

Ứng dụng xem ảnh và video cho Windows. Giao diện tiếng Việt, mở được hầu hết định dạng, kèm cắt, ghép và tải video theo link.

## Tải và cài đặt

Dành cho Windows 10/11 64-bit. Chọn một trong hai:

- **[NView-Setup.exe](https://github.com/thnguyenc12kn/NView/raw/HEAD/tai-ve/NView-Setup.exe)** (khoảng 1 MB): tự tải thêm khoảng 240 MB khi cài, cần có mạng.
- **[NView-Setup-day-du.exe](https://github.com/thnguyenc12kn/NView/releases/latest/download/NView-Setup-day-du.exe)**: bản đầy đủ, cài không cần mạng, hợp để lưu lại.

Bấm đúp vào tệp, đợi thanh tiến trình chạy xong là NView tự mở. Nếu Windows cảnh báo, bấm **More info**, rồi **Run anyway**: ứng dụng chưa có chữ ký số nên Windows hỏi lại.

Cách khác: tải [NView.zip](https://github.com/thnguyenc12kn/NView/raw/HEAD/tai-ve/NView.zip), chọn **Extract All** rồi chạy **CAI-DAT.bat**.

Khi có bản mới, NView hiện nút **Cập nhật**. Muốn gỡ thì vào **Settings > Apps > Installed apps**.

## Tính năng

- **Ảnh:** JPG, PNG, WebP, GIF, HEIC, AVIF, TIFF, PSD, JXL, ảnh RAW và nhiều loại khác. Phóng to, xoay, lật, trình chiếu, lưu bản sao.
- **Video:** MP4, MKV, MOV, AVI, WMV, FLV, MPG, WebM và nhiều loại khác. Chỉnh tốc độ, tua từng khung hình, chụp khung hình, nhớ chỗ đang xem.
- **Phụ đề:** SRT, VTT, ASS và phụ đề có sẵn trong video.
- **Cắt video:** cắt nhanh giữ nguyên chất lượng, hoặc cắt chính xác từng khung hình.
- **Ghép video:** kéo để đổi thứ tự, ghép được các video khác cỡ và khác định dạng.
- **Mở link:** xem hoặc tải video từ YouTube, Facebook, TikTok và nhiều trang khác. Tải chạy ngầm.

Chỉ tải video của bạn hoặc video bạn được phép dùng.

## Phím tắt

| Phím | Việc |
| --- | --- |
| Ctrl+O, Ctrl+L | Mở thư mục, mở link |
| Space | Phát hoặc dừng; ảnh tiếp theo |
| ← → | Ảnh trước, ảnh sau; tua 5 giây khi xem video |
| Page Up, Page Down | Tệp trước, tệp sau |
| F, Esc | Toàn màn hình, quay lại |
| R, H | Xoay, lật ảnh |
| T | Cắt video |
| C, M, L | Phụ đề, tắt tiếng, phát lặp |
| , và . | Lùi, tới một khung hình |
| Home | Xem từ đầu |

## Dành cho người phát triển

Chạy từ mã nguồn:

1. `npm install`
2. Tải FFmpeg 8.1 "win64-gpl-shared" từ [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds/releases), chép các tệp trong `bin` vào `vendor/ffmpeg-win`.
3. `npm start`

Phát hành: tăng `version` trong `package.json`, chạy `scripts/phat-hanh.sh "Nội dung thay đổi"`, rồi đẩy lên GitHub. Thêm `FULL=1` ở trước để tạo cả bản đầy đủ trong `dist/`, tệp này đăng ở mục Releases. Ứng dụng đọc `tai-ve/cap-nhat.json` để biết có bản mới.

- `src/main`: đọc tệp, FFmpeg, link, phụ đề, cập nhật
- `src/ui`: giao diện
- `build`: bộ cài và gỡ cài đặt
- `test`: kiểm tra tự động

## Giấy phép

GPL-3.0-or-later. NView dùng [Electron](https://www.electronjs.org), [FFmpeg](https://ffmpeg.org), [yt-dlp](https://github.com/yt-dlp/yt-dlp), [Deno](https://deno.com), [libheif](https://github.com/strukturag/libheif), [exifr](https://github.com/MikeKovarik/exifr) và biểu tượng [Lucide](https://lucide.dev).
