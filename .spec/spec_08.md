參考 PM 提供的產品需求資訊，將附圖 `spec_08.jpeg` 視為 PM 提供的 Figma Prototype 設計稿，從零開始完整實作出一個功能齊全、可實際互動操作的網頁應用程式。

# Core Constraints (嚴格限制)
1. **禁止聯網查詢**：絕對不允許使用任何搜尋工具、上網查詢或參考現有市面上的任何類似日曆產品（包含 Google Calendar 或其他競品）。所有的架構設計、資料結構、互動邏輯與邊界條件，都必須完全基於附圖的視覺線索與你的工程專業進行獨立推論與實作。
2. **禁止敷衍與留白**：不允許留下任何 `TODO`、假按鈕、無反應的佔位符（Placeholder）或僅有靜態畫面的假互動。附圖中出現的每一個 UI 元件、圖示、選單與區塊，都必須具備真實可用的前端狀態，並透過 `sessionStorage` 進行資料持久化。
3. **輸出目錄與入口規定**：所有產出檔案必須統一輸出在 `preview-${spec_num}-${MODLE_NAME}-${TIME_COST_MINUTES}-${FILE_CREATED_AT_YYYYMMDDHHMMSS}/` 路徑內，且應用程式入口點必須為該目錄下的 `index.html`。

# Visual Analysis & Feature Inference (基於設計稿的功能推論要求)
請仔細解析附圖中的所有視覺元素，並自行推論補足其背後的完整功能規格。