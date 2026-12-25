# NView

Xem ảnh và video trên Windows, cắt nhanh và ghép video cơ bản, xem và tải video theo link.

## Tải và cài

1. Tải [NView.zip](https://github.com/thnguyenc12kn/NView/raw/HEAD/tai-ve/NView.zip) (khoảng 2,4 MB).
2. Chuột phải vào tệp, chọn **Extract All**.
3. Bấm đúp **CAI-DAT.bat**. Lần đầu bộ cài tải thêm khoảng 240 MB.

Từ bản 1.2, NView tự báo khi có bản mới. Gỡ cài đặt trong Settings, Apps, Installed apps.

## Chạy từ mã nguồn

1. `npm install`
2. Tải FFmpeg 8.1 "win64-gpl-shared" từ https://github.com/BtbN/FFmpeg-Builds/releases, chép các tệp trong `bin` vào `vendor/ffmpeg-win`.
3. `npm start`

## Đóng gói bộ cài

`npm run dist`, kết quả nằm trong `dist`. Trên Linux cần cài thêm Wine.

## Phát hành bản mới

Tăng `version` trong `package.json`, chạy `scripts/phat-hanh.sh "Nội dung thay đổi"` rồi đẩy lên GitHub. Ứng dụng đọc `tai-ve/cap-nhat.json` để biết có bản mới.

## Cấu trúc

- `src/main/media.js`: nhận dạng, chuyển đổi, cắt, ghép (FFmpeg, libheif)
- `src/main/links.js`: xem và tải theo link (yt-dlp, tự tải về lần dùng đầu)
- `src/main/main.js`: cửa sổ, hộp thoại, đọc thư mục
- `src/ui`: giao diện
- `test`: kiểm tra tự động, cần FFmpeg bản Linux trong `vendor/ffmpeg-linux`

Giấy phép GPL-3.0 (đi kèm FFmpeg bản GPL). Biểu tượng Lucide, giấy phép ISC.
