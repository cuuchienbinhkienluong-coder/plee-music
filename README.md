## Plee Music — Web App

Phiên bản web app của **Open Source Ultimate Music**, xây dựng với React, Vite và TypeScript, đi kèm hệ thống API serverless (`api/`), hỗ trợ PWA (`public/plee.webmanifest`) và kết nối với trình duyệt mở rộng (`extension/`), cầu nối (`public/bridge/`) cũng như bản đóng gói Android qua Capacitor[span_0](start_span)[span_0](end_span)[span_1](start_span)[span_1](end_span).

## Điểm nổi bật của Web App

- **Giao diện & điều hướng:** Khung ứng dụng (`src/components/Shell.tsx`), các trang chính (`Home`, `Search`, `Explore`, `Artist`, `Playlist`, `Library`, `Profile`, `Settings/Extras`) và bảng cài đặt (`src/components/SettingsSheet.tsx`)[span_2](start_span)[span_2](end_span).
- **Trình phát & tinh chỉnh âm thanh:** `src/components/NowPlaying.tsx`, `src/lib/engine.ts`, EQ / AutoEQ (`src/lib/eq.ts`, `src/lib/autoeqData.ts`), hiệu ứng âm thanh (`src/components/SoundMods.tsx`), trộn nhạc (`src/components/MixPanel.tsx`, `src/lib/smartmix.ts`, `src/lib/mashup.ts`)[span_3](start_span)[span_3](end_span).
- **Lời bài hát & tương tác:** Hiển thị lời (`src/components/LyricsView.tsx`, `src/components/WordLine.tsx`), phân tích (`src/pages/LyricAnalysis.tsx`), trình sửa LRC (`src/pages/LrcEditor.tsx`), thẻ lời (`src/pages/LyricCard.tsx`)[span_4](start_span)[span_4](end_span).
- **Video / Tube & khám phá:** Trình phát Tube (`src/components/TubePlayer.tsx`, `src/pages/Tube.tsx`, `src/pages/TubeWatch.tsx`), podcast (`src/pages/Podcasts.tsx`), tin tức (`src/pages/News.tsx`), mini-game & sáng tạo (`Guess`, `Remixy`, `Generate`, `Versus`)[span_5](start_span)[span_5](end_span).
- **Tùy biến giao diện:** `src/components/PlayerStyles.tsx`, `src/components/player-styles.css`, bảng màu (`src/lib/palette.ts`), phông chữ (`src/lib/fonts.ts`), hiệu ứng viền/chất lỏng (`EdgeLight.tsx`, `Fluid.tsx`)[span_6](start_span)[span_6](end_span).

## Kiến trúc thư mục Web App

- `index.html` — Điểm vào HTML và cấu hình trang[span_7](start_span)[span_7](end_span).
- `src/main.tsx` & `src/App.tsx` — Khởi tạo ứng dụng và định tuyến/trạng thái gốc[span_8](start_span)[span_8](end_span).
- `src/pages/` — Các màn hình/trang chức năng[span_9](start_span)[span_9](end_span).
- `src/components/` — Thành phần giao diện, trình phát, thẻ dữ liệu và widget[span_10](start_span)[span_10](end_span).
- `src/lib/` — Store trạng thái (`store.ts`, `moreStore.ts`), nguồn nhạc, xử lý âm thanh, đồng bộ và tiện ích[span_11](start_span)[span_11](end_span).
- `src/contexts/AuthContext.tsx` — Quản lý ngữ cảnh đăng nhập/phiên[span_12](start_span)[span_12](end_span).
- `api/` — Serverless endpoints (danh mục, lời bài hát, thư viện, playlist, jam, tempo, versus, podcast, tin tức, ghim, DB)[span_13](start_span)[span_13](end_span).
- `public/` — Icon PWA (`plee-192.png`, `plee-512.png`, `plee-favicon.svg`), `plee.webmanifest`, `bridge/`[span_14](start_span)[span_14](end_span).

## Chạy cục bộ

1. Cài đặt gói phụ thuộc:
   ```bash
   npm install
<p align="center">
  <img src="./public/logo-mark.png" alt="Plee Music Logo" width="112" />
</p>

# Plee Music — Web App

Phiên bản web app của **Open Source Ultimate Music**, xây dựng với React, Vite và TypeScript, đi kèm hệ thống API serverless (`api/`), hỗ trợ PWA (`public/plee.webmanifest`) và kết nối với trình duyệt mở rộng (`extension/`), cầu nối (`public/bridge/`) cũng như bản đóng gói Android qua Capacitor.

- 🌐 **Repository:** https://github.com/cuuchienbinhkienluong-coder/plee-music
- 📱 **Android APK Workflows:** https://github.com/cuuchienbinhkienluong-coder/plee-music/actions
- 🧩 **Extension:** `./extension/`
- 🔗 **Bridge:** `./public/bridge/plee-presence-bridge.mjs`

## Điểm nổi bật của Web App

- **Giao diện & điều hướng:** Khung ứng dụng (`src/components/Shell.tsx`), các trang chính (`Home`, `Search`, `Explore`, `Artist`, `Playlist`, `Library`, `Profile`, `Settings/Extras`) và bảng cài đặt (`src/components/SettingsSheet.tsx`).
- **Trình phát & tinh chỉnh âm thanh:** `src/components/NowPlaying.tsx`, `src/lib/engine.ts`, EQ / AutoEQ (`src/lib/eq.ts`, `src/lib/autoeqData.ts`), hiệu ứng âm thanh (`src/components/SoundMods.tsx`), trộn nhạc (`src/components/MixPanel.tsx`, `src/lib/smartmix.ts`, `src/lib/mashup.ts`).
- **Lời bài hát & tương tác:** Hiển thị lời (`src/components/LyricsView.tsx`, `src/components/WordLine.tsx`), phân tích (`src/pages/LyricAnalysis.tsx`), trình sửa LRC (`src/pages/LrcEditor.tsx`), thẻ lời (`src/pages/LyricCard.tsx`).
- **Video / Tube & khám phá:** Trình phát Tube (`src/components/TubePlayer.tsx`, `src/pages/Tube.tsx`, `src/pages/TubeWatch.tsx`), podcast (`src/pages/Podcasts.tsx`), tin tức (`src/pages/News.tsx`), mini-game & sáng tạo (`Guess`, `Remixy`, `Generate`, `Versus`).
- **Tùy biến giao diện:** `src/components/PlayerStyles.tsx`, `src/components/player-styles.css`, bảng màu (`src/lib/palette.ts`), phông chữ (`src/lib/fonts.ts`), hiệu ứng viền/chất lỏng (`EdgeLight.tsx`, `Fluid.tsx`)[span_0](start_span)[span_0](end_span)[span_1](start_span)[span_1](end_span)[span_2](start_span)[span_2](end_span).

## Kiến trúc thư mục Web App

- `index.html` — Điểm vào HTML và cấu hình trang
- `src/main.tsx` & `src/App.tsx` — Khởi tạo ứng dụng và định tuyến/trạng thái gốc
- `src/pages/` — Các màn hình/trang chức năng
- `src/components/` — Thành phần giao diện, trình phát, thẻ dữ liệu và widget
- `src/lib/` — Store trạng thái (`store.ts`, `moreStore.ts`), nguồn nhạc, xử lý âm thanh, đồng bộ và tiện ích
- `src/contexts/AuthContext.tsx` — Quản lý ngữ cảnh đăng nhập/phiên
- `api/` — Serverless endpoints (danh mục, lời bài hát, thư viện, playlist, jam, tempo, versus, podcast, tin tức, ghim, DB)
- `public/` — Icon PWA (`plee-192.png`, `plee-512.png`, `plee-favicon.svg`), `plee.webmanifest`, `bridge/`[span_3](start_span)[span_3](end_span)

## Chạy cục bộ

1. Cài đặt gói phụ thuộc:
   ```bash
   npm install

