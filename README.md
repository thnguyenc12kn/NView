# NView

Ứng dụng xem ảnh và video cho Windows. Giao diện tiếng Việt, mở được hầu hết định dạng, kèm cắt, ghép và tải video theo link.

## Tải và cài đặt

Dành cho Windows 10/11 64-bit.

**[Tải NView-Setup.exe](https://github.com/thnguyenc12kn/NView/raw/HEAD/tai-ve/NView-Setup.exe)** (khoảng 1 MB). Lần đầu cần có mạng, bộ cài tải thêm khoảng 240 MB.

Bấm đúp vào tệp, đợi thanh tiến trình chạy xong là NView tự mở. Nếu Windows cảnh báo, bấm **More info**, rồi **Run anyway**: ứng dụng chưa có chữ ký số nên Windows hỏi lại.

Cách khác: tải [NView.zip](https://github.com/thnguyenc12kn/NView/raw/HEAD/tai-ve/NView.zip), chọn **Extract All** rồi chạy **CAI-DAT.bat**.

Khi có bản mới, NView hiện nút **Cập nhật**. Muốn gỡ thì vào **Settings > Apps > Installed apps**.

## Tính năng

- **Ảnh:** JPG, PNG, WebP, GIF, HEIC, AVIF, TIFF, PSD, JXL, ảnh RAW và nhiều loại khác. Phóng to, xoay, lật, lưu bản sao.
- **Trình chiếu:** chiếu lần lượt từng thư mục, kể cả thư mục con, hoặc chỉ những ảnh đang chọn. Có 9 kiểu chuyển ảnh, tự chọn số giây mỗi ảnh.
- **Menu chuột phải:** bấm chuột phải vào ảnh, video hoặc thư mục rồi chọn **Xem bằng NView**. Trên Windows 11, mục này nằm trong **Show more options**.
- **Video:** MP4, MKV, MOV, AVI, WMV, FLV, MPG, WebM và nhiều loại khác. Chỉnh tốc độ, tua từng khung hình, chụp khung hình, nhớ chỗ đang xem.
- **Phụ đề:** SRT, VTT, ASS và phụ đề có sẵn trong video.
- **Cắt nhanh:** lấy một đoạn, giữ nguyên chất lượng, hoặc chính xác từng khung hình.
- **Chỉnh video:** kéo thả trên dải thời gian để cắt, chia đôi, ghép, đổi thứ tự; đổi tốc độ, âm lượng, xoay, lật, phóng to và dời hình; hoàn tác được. Ghép được các video khác cỡ và khác định dạng.
- **YouTube trong ứng dụng:** lướt, tìm, xem như trên trang web và tải video đang xem về máy.
- **Mở link:** xem hoặc tải video từ YouTube, Facebook, TikTok và nhiều trang khác. Tải chạy ngầm. Xem được link phát trực tiếp kiểu VLC: .m3u8, rtsp, rtmp, udp, rtp, srt.

Chỉ tải video của bạn hoặc video bạn được phép dùng.

## Phím tắt

| Phím | Việc |
| --- | --- |
| Ctrl+O, Ctrl+L | Mở thư mục, mở link |
| Ctrl+Y | Mở YouTube |
| Space | Phát hoặc dừng; ảnh tiếp theo; tạm dừng trình chiếu |
| F5 | Trình chiếu khi đang xem ảnh |
| ← → | Ảnh trước, ảnh sau; tua 5 giây khi xem video |
| Page Up, Page Down | Tệp trước, tệp sau |
| F, Esc | Toàn màn hình, quay lại |
| R, H | Xoay, lật ảnh |
| T | Cắt nhanh |
| S / I / O | Khi chỉnh video: cắt đôi / bỏ phần trước / bỏ phần sau vạch đỏ |
| Delete, Ctrl+D, Ctrl+Z | Khi chỉnh video: xoá đoạn, nhân đôi, hoàn tác |
| Ctrl+← / Ctrl+→ | Khi chỉnh video: chuyển đoạn sang trái / phải |
| C, M, L | Phụ đề, tắt tiếng, phát lặp |
| , và . | Lùi, tới một khung hình |
| Home | Xem từ đầu |

## Dành cho người phát triển

Chạy từ mã nguồn:

1. `npm install`
2. Tải FFmpeg 8.1 "win64-gpl-shared" từ [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds/releases), chép các tệp trong `bin` vào `vendor/ffmpeg-win`.
3. `npm start`

Phát hành: tăng `version` trong `package.json`, chạy `scripts/phat-hanh.sh "Nội dung thay đổi"`, rồi đẩy lên GitHub. Thêm `FULL=1` ở trước để tạo cả bản đầy đủ trong `dist/`, tệp này quá lớn để đưa vào kho. Ứng dụng đọc `tai-ve/cap-nhat.json` để biết có bản mới.

- `src/main`: đọc tệp, FFmpeg, link, phụ đề, cập nhật, menu chuột phải
- `src/ui`: giao diện
- `build`: bộ cài và gỡ cài đặt
- `test`: kiểm tra tự động

## Giấy phép

GPL-3.0-or-later. NView dùng [Electron](https://www.electronjs.org), [FFmpeg](https://ffmpeg.org), [yt-dlp](https://github.com/yt-dlp/yt-dlp), [Deno](https://deno.com), [libheif](https://github.com/strukturag/libheif), [exifr](https://github.com/MikeKovarik/exifr) và biểu tượng [Lucide](https://lucide.dev).
