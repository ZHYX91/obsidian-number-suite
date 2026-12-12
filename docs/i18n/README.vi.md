# Number Suite

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Tiếng Việt](README.vi.md) · [العربية](README.ar.md)

Number Suite hiển thị số thứ tự cho tiêu đề, chú thích, liên kết tham chiếu, chú thích chân trang và cuối tài liệu trong Obsidian. Chỉ hiển thị trên màn hình sẽ không sửa tệp Markdown; ghi số vào nội dung là thao tác riêng.

Đây là **hướng dẫn ngắn** cho các thao tác thường dùng. Chi tiết về H7–H9, liên kết chú thích với đối tượng, tham chiếu ổn định, chú thích chân trang và chú thích cuối nằm trong bản nâng cao [tiếng Anh](../advanced.md) và [tiếng Trung giản thể](../advanced.zh-CN.md).

<!-- section: installation -->
## Cài đặt

Cần Obsidian 1.12.7 trở lên trên máy tính hoặc Android. Chưa xác minh hoạt động trên iOS.

1. Trong Cài đặt → Phần mở rộng của bên thứ ba → Duyệt, tìm Number Suite, cài đặt rồi bật plugin.
2. Để cài thủ công, tải ZIP của phiên bản từ [GitHub Releases](https://github.com/ZHYX91/obsidian-number-suite/releases), giải nén rồi đặt thư mục `number-suite` vào `.obsidian/plugins/`. Bạn cũng có thể chép `main.js`, `manifest.json` và `styles.css` của cùng một bản phát hành vào `.obsidian/plugins/number-suite/`.
3. Tải lại Obsidian và bật plugin. Không trộn tệp từ các phiên bản khác nhau.

**Cập nhật thủ công:** Trong thư mục plugin hiện có, chỉ thay `main.js`, `manifest.json` và `styles.css` bằng các tệp cùng một bản phát hành. Giữ lại `data.json` để bảo toàn cài đặt. Nếu có `recovery.json`, `recovery.pending.json` và `recovery.initial.json`, cũng cần giữ lại: các tệp này lưu dữ liệu hoàn tác và khôi phục thao tác hàng loạt. Không ghi đè hoặc xóa tệp khi cập nhật.

<!-- section: quick-start -->
## Bắt đầu

Mở một ghi chú Markdown, rồi chạy lệnh **Mở điều khiển của ghi chú hiện tại** trong bảng lệnh. Bảng bên của ghi chú hiện tại vẫn mở được khi thanh biểu tượng đang ẩn.

1. Trong **Cài đặt → Number Suite → Đánh số tiêu đề**, bật **“Hiện số ảo”**.
2. Mở Live Preview hoặc chế độ đọc. Số xuất hiện cạnh tiêu đề nhưng nội dung tệp không thay đổi.
3. Để lưu số vào Markdown, hãy mở ghi chú ở chế độ chỉnh sửa. Trong thanh bên, chọn **Sửa nội dung**, sau đó chọn **Ghi số vào ghi chú hiện tại**. Kiểm tra bản xem trước rồi áp dụng.

Tùy chọn riêng của ghi chú được lưu vào Properties; bản thân việc hiển thị không viết lại tiêu đề. Bản xem trước thu gọn theo tệp và hiện số thay đổi, cảnh báo. Mở từng tệp rồi tải thêm để xem hết kết quả. Tắt plugin sẽ dừng các lần ghi mới của xử lý hàng loạt hoặc hoàn tác; lần ghi đã gửi vẫn có thể hoàn tất. Nếu không thể khôi phục an toàn, hãy giữ các tệp `recovery.json`, `recovery.pending.json` và `recovery.initial.json` hiện có trong thư mục plugin và kiểm tra các ghi chú trước.

Dùng lệnh **Mở sơ đồ tư duy tiêu đề** để xem cấu trúc ghi chú và bật **Điều chỉnh cấu trúc** để sắp xếp các phần. Để chuyển cả phần xuống dưới một tiêu đề khác, hãy bật **Hiển thị và giao diện → Cho phép đổi tiêu đề cha** (mặc định tắt). Thả phần đó vào giữa tiêu đề đích hoặc chọn vị trí bằng **Di chuyển mục**. Thao tác này sửa Markdown và có thể hoàn tác.

<!-- section: captions -->
## Chú thích và tham chiếu

Trên hình ảnh, bảng, công thức riêng hoặc khối mã, thêm dòng bắt đầu bằng `Figure:`, `Table:`, `Equation:` hoặc `Code:`. Giữ nguyên các từ khóa tiếng Anh này. Chú thích có thể hiển thị số. Dùng `@[[#Tiêu đề]]` để tham chiếu trong cùng ghi chú. Dùng `@[[#^block-id]]` khi ID khối thuộc về tiêu đề hoặc chú thích. Liên kết tới khối đoạn văn thông thường vẫn hoạt động theo mặc định của Obsidian. Chú thích chân trang `[^id]` và cuối tài liệu `[^endnote:id]` được đánh số riêng.

Mặc định, chú thích được đánh số trong toàn bộ ghi chú. Bạn có thể bắt đầu đếm lại ở cấp tiêu đề đã chọn, ví dụ **Figure 1.2-1**.

```markdown
Figure: Architecture

![[architecture.png]]
```

Khi di chuyển chú thích hoặc sửa chữ hoa, chữ thường của từ khóa, ID khối có sẵn trên cùng dòng hay các dòng sau vẫn đi cùng chú thích. Tham chiếu khối hiện có vẫn trỏ đến chú thích đó.

Số trên liên kết thông thường đến tiêu đề trong cùng ghi chú (ví dụ `[[#Plan]]`) mặc định bị tắt và có thể bật riêng. Lệnh “Sao chép tham chiếu chéo” dùng lại ID khối đã có. Nếu cần ID mới, bạn có thể xem trước thay đổi trước khi ghi. Chú thích `[^footnote:id]` được đánh số chung với `[^id]`.

<!-- section: numbering -->
## Kiểu đánh số và bảo vệ tệp

Có kiểu phân cấp thông thường, ví dụ cho văn bản hành chính và pháp lý Trung Quốc, cùng các kiểu chữ số Trung Quốc phồn thể, Nhật, Hàn và Ả Rập–Ấn Độ. Đổi ngôn ngữ giao diện không tự động đổi kiểu. Chọn kiểu cũng không ghi vào Markdown. Các lệnh ghi, xóa, đánh số lại, tạo chú thích hoặc thêm ID tham chiếu có thể sửa tệp. Hãy xem trước và sao lưu vì liên kết đến tiêu đề có thể bị ảnh hưởng. Tiêu đề cấp 7–9 dùng cú pháp mở rộng.

Khi ghi số, bạn có thể thêm dấu U+2060 vô hình. Tùy chọn thử nghiệm này mặc định bị tắt. Khi dọn dẹp, bạn có thể chỉ xóa dấu và giữ lại số hiển thị. “Khôi phục tất cả” xóa thiết lập Number Suite riêng của ghi chú này để ghi chú dùng lại thiết lập chung. Các thuộc tính khác vẫn được giữ nguyên.

<!-- section: settings -->
## Tìm phần cài đặt

Tùy chọn xử lý hàng loạt nằm trong **Ghi số và dọn dẹp**, liên kết trong **Liên kết và tham chiếu** và cách hiển thị số trong **Hiển thị và giao diện**.

<!-- section: limitations -->
## Phạm vi và giới hạn

- Mỗi tệp Markdown dùng một quy tắc đánh số. Chú thích và tham chiếu cũng được xử lý trong cùng tệp.
- Tiêu đề và chú thích trong danh sách, trích dẫn, ví dụ mã, khối HTML và frontmatter không tham gia đánh số tài liệu. Chú thích chân trang và tham chiếu trong văn bản danh sách thông thường vẫn dùng được.
- Với Structural Tables, thao tác chú thích cần xác minh tệp, văn bản nguồn và khoảng chính xác. Phiên bản cũ hoặc bảng chưa được hỗ trợ sẽ hiện mục bị vô hiệu hóa kèm giải thích. Khi đó, hãy thêm hoặc sửa chú thích thủ công ở chế độ nguồn.

<!-- section: privacy-and-support -->
## Quyền riêng tư và trợ giúp

Plugin chạy cục bộ, không kết nối mạng hay thu thập dữ liệu sử dụng. Hiển thị số không sửa ghi chú. Hãy kiểm tra bản xem trước khi ghi, xóa hoặc đánh số lại. Đổi văn bản tiêu đề có thể ảnh hưởng liên kết hiện có. Khi báo lỗi, hãy gửi phiên bản, các bước và ví dụ Markdown tối thiểu không chứa nội dung riêng tư.

[Hướng dẫn đầy đủ bằng tiếng Anh](../../README.md) · [Báo lỗi](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) · [Giấy phép MIT](../../LICENSE)
