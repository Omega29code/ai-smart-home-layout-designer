# AI Smart Home Layout Designer（AI 智慧住宅 2D 室內平面配置系統）

[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Konva](https://img.shields.io/badge/Konva.js-2D_CAD_Canvas-0D83CD)](https://konvajs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.11+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![ezdxf](https://img.shields.io/badge/CAD-ezdxf-orange)](https://ezdxf.readthedocs.io/)
[![Shapely](https://img.shields.io/badge/Geometry-Shapely-blue)](https://shapely.readthedocs.io/)

一套專業級、可實際運作的 **CAD 建築平面圖解析與 AI 智慧室內配置設計系統**。支援匯入真實建築 `.dxf` 平面圖、自動辨識空間與坪數、一鍵生成 5 種差異化家具配置方案、提供具 **牆面/邊角磁吸切齊** 與 **底圖清理工具** 的互動式 2D CAD 編輯器，並可匯出 **保留原建築圖層的可編輯 DXF** 與 **精準工程比例向量 PDF**。

---

## 核心功能

### 1. DXF 匯入與專業 CAD 解析（Module A）
- 支援上傳 `.dxf`、載入工作區實測圖檔或內建標準範例（`2房1廳標準宅`、`3房2廳標準宅`）。
- 基於 `ezdxf`（含 `recover.readfile()` 容錯備援），遞迴展開 `INSERT` 嵌套圖塊，支援 `LINE`、`LWPOLYLINE`、`POLYLINE`、`ARC`、`CIRCLE`、`TEXT`、`MTEXT`、`DIMENSION`、`SOLID`、`MLINE`、`HATCH`。
- **OCS → WCS 鏡像座標轉換**：正確還原 AutoCAD 鏡像圖塊（`extrusion = (0, 0, -1)`）的門弧與衛浴圖元，避免圖元鏡像飛偏。
- **MTEXT / TEXT 排版控制碼清理**：自動移除 `\pt...;`、`\A1;`、`{}` 等 AutoCAD 內部格式碼並轉換 `%%c`→`Ø`、`%%d`→`°`、`%%p`→`±`。
- 自動偵測 `$INSUNITS`（`mm` / `cm` / `m`）並提供畫布 **兩點量測比例校正** 工具。
- 原始建築底圖鎖定為唯讀參考層，支援中英文圖層分類與單層/全部顯示開關。

### 2. 智慧房間辨識與空間坪數列表（Module B）
- 使用 `Shapely` 牆線端點吸附與 `polygonize` 萃取封閉房間多邊形。
- 針對真實建築 DXF（雙線牆、開口門窗導致無法嚴格閉合）內建 **Voronoi 空間分區備援**，結合圖面文字標籤（`客廳`、`餐廳`、`廚房`、`主臥室`、`臥室`、`主浴`、`客浴`、`陽台` 等）自動推論空間邊界與房型。
- 左側 **「房間清單」** 以乾淨表格統計各空間面積（`m²` / `坪`）與總坪數，支援點擊定位、手動繪製/拖曳頂點修正與刪除單一空間；畫布上提供 **「房間框線」** 開關，預設保持圖面清爽。

### 3. AI 家具配置生成（Module C）
- **免 API Key 本地確定性幾何求解器**：一次生成 5 種差異化策略方案：
  1. **空間最佳化**：最大化動線寬度與收納坪效
  2. **現代極簡**：俐落留白、精簡家具數量與視線通透
  3. **精品現代**：放大主家具尺度、強調視覺焦點
  4. **親子友善**：寬敞安全動線與多人互動空間
  5. **彈性多功能**：複合式家具配置，支援居家辦公
- **選填式 LLM Adapter**：可填入 OpenAI（`gpt-4o-mini`）或 Gemini（`gemini-2.5-flash`）API Key 取得語意化建議，所有輸出仍強制經由 `Shapely` 幾何防碰撞與動線修復。

### 4. 2D CAD 家具圖庫與自訂物件（Module D）
- 內建 **36 種俯視 CAD 向量家具符號**，涵蓋客廳、臥室、餐廳、廚房、衛浴與其他機能區。
- 支援 **「＋ 自訂」新增物件**：可自訂名稱、分類、寬度/深度（mm）、材質樣式、線條與填色，自動儲存於瀏覽器 `localStorage` 並支援拖放與刪除。

### 5. 互動式 2D CAD 編輯器（Module E）
- 基於 `Konva.js`（單層批次 `sceneFunc` 繪製 20 MB 級大型 DXF 仍維持流暢縮放平移）。
- **牆面與邊角自動磁吸切齊**：拖放或移動家具時自動貼齊牆線、柱體、房間邊界、轉角與相鄰家具（拖曳時顯示青色對齊虛線／綠色邊角方框；按住 `Alt` 可暫時停用）。
- **精細格線與 1° 旋轉微調**：支援 `1mm` / `5mm` / `10mm` / `20mm` / `50mm` / `100mm` / `200mm` / `500mm` 格距，右側屬性欄支援 **1° 步進輸入與滑桿微調**。
- **清理底圖工具**：支援在畫布以「點選」或「紅框框選」刪除匯入 DXF 的多餘文字、曲線（圓弧/圓）或線段（支援 `全部` / `僅文字` / `僅曲線` / `僅線段` 篩選與最多 20 步復原，不修改磁碟原始 `.dxf` 檔）。
- **淺色預設 CAD 工作區 / 深色模式切換**，支援多選框選、對齊分布、尺寸標註與 Undo / Redo（`Ctrl+Z` / `Ctrl+Y`）。

### 6. 設計風格主題與多版本比較（Module F & H）
- 內建 **8 套室內設計風格主題**（現代極簡、北歐簡約、日式禪風、當代奢華、工業風、北歐自然、溫潤現代、古典歐風）與材質紋理（實心、木紋、大理石、磁磚、布藝）。
- 獨立保存原始底圖與多個設計版本，提供 **多方案並排比較視窗**（含縮圖預覽、家具數、衝突數、空間利用率、複製/重命名/切換/刪除與個別匯出）。

### 7. 幾何與空間驗證（Module G）
- 透過可調式 `ClearanceRules`（主/次走道寬度、門扇淨空、窗距、家具間距與操作空間）檢查牆柱碰撞、家具重疊、門扇開啟侵入與空間利用率，支援單筆警示手動覆寫（Override）。
- > **免責聲明**：本系統之檢查結果為 **「幾何與空間使用驗證（非建築法規合規認證）」**，不構成任何特定地區建築法規之合規保證。

### 8. 匯出與專案持久化（Module I）
- **可編輯 DXF 匯出**：以原始 `.dxf` 為底檔完整保留原建築圖層與圖塊，反向換算回原始單位並將家具、文字、房間、標註獨立寫入 `AI_FURNITURE`、`AI_FURNITURE_TEXT`、`AI_ROOMS`、`AI_DIMENSIONS` 圖層。
- **精準比例向量 PDF 匯出**：基於 `ReportLab` 輸出 `A4` / `A3` / 自訂紙張、直/橫向、彩色/黑白、`1:50` / `1:100` / `1:150` / 自動比例尺之純向量 PDF（含繁體中文字型、工程圖框、比例尺、房間面積表與家具圖例），並提供即時內嵌預覽。
- **專案儲存**：後端 SQLite 專案庫（`backend/data/projects.db`）+ 完整 `.json` 專案檔匯出/匯入 + 前端 `localStorage` 自動暫存。

---

## 系統架構

```mermaid
flowchart LR
    subgraph Frontend["前端 (React + TS + Vite + Tailwind + Konva.js)"]
        UI["純繁體中文 CAD 工作區\n(淺色預設 / 深色切換)"]
        Canvas["Konva 2D 互動畫布\n底圖批次渲染 + 磁吸切齊 + 底圖清理"]
        Store["Zustand 狀態管理\n(版本 / Undo-Redo / 自訂家具 / 清理紀錄)"]
        UI --> Store --> Canvas
    end

    subgraph Backend["後端 (Python 3.11 + FastAPI + Pydantic)"]
        API["REST API\n/api/dxf /api/rooms /api/layout /api/projects /api/export"]
        DXF["ezdxf 解析與匯出\n(圖塊展開 / OCS->WCS / 分層輸出)"]
        Geo["Shapely 空間引擎\n(房間辨識 / AI 配置 / 幾何驗證)"]
        PDF["ReportLab 向量 PDF\n(精準比例 / 繁體中文圖框)"]
        DB["SQLite 專案庫 + 原始 DXF 倉儲"]
    end

    Frontend <-->|"HTTP JSON / Multipart"| API
    API --> DXF & Geo & PDF & DB
```

### 目錄結構

```text
2D floorplan/
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                   # FastAPI 入口與 CORS 設定
│   │   ├── config.py                 # 路徑與 SQLite 設定
│   │   ├── db.py                     # SQLite 初始化
│   │   ├── models/                   # Pydantic 資料模型 (cad, furniture, layout, project)
│   │   ├── routers/                  # API 路由 (dxf, rooms, layout, export, projects)
│   │   └── services/
│   │       ├── dxf_parser.py         # ezdxf 解析、OCS->WCS、MTEXT 清理、比例校正
│   │       ├── room_recognizer.py    # Shapely polygonize + Voronoi 空間辨識
│   │       ├── furniture_catalog.py  # 36 種標準家具型錄
│   │       ├── ai_layout_engine.py   # 本地 5 策略 AI 求解器 + 選填 LLM Adapter
│   │       ├── layout_validator.py   # Shapely 碰撞/淨空/動線驗證
│   │       ├── dxf_exporter.py       # 保留原底圖的可編輯 DXF 匯出
│   │       ├── pdf_exporter.py       # ReportLab 精準比例向量 PDF 匯出
│   │       ├── project_store.py      # SQLite 專案 CRUD 與 JSON 匯入/匯出
│   │       └── sample_dxf.py         # 內建 2房1廳 / 3房2廳範例 DXF 生成器
│   └── tests/                        # Pytest 整合測試套件
├── frontend/
│   ├── package.json
│   ├── vite.config.ts                # Vite /api 代理設定
│   └── src/
│       ├── types/                    # TypeScript 型別定義
│       ├── api/client.ts             # 型別安全 API 客戶端
│       ├── data/                     # 36 種家具型錄 & 8 套風格主題
│       ├── store/useProjectStore.ts  # Zustand 全域狀態、Undo/Redo、自訂圖庫、底圖清理
│       └── components/               # CadCanvas, FurnitureSymbol, Sidebars, Toolbar, Modals
└── README.md
```

---

## 快速開始

### 環境需求
- **Python 3.11+**
- **Node.js 18+**（建議 LTS / 20+）

### 1. 安裝並啟動後端（Terminal 1）

**Windows PowerShell：**
```powershell
cd backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**macOS / Linux：**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. 安裝並啟動前端（Terminal 2）

> Windows PowerShell 若封鎖 `npm.ps1`，請改用 `npm.cmd`。

```powershell
cd frontend
npm.cmd install
npm.cmd run dev -- --host 127.0.0.1 --port 5173
```

啟動後開啟瀏覽器前往：**http://127.0.0.1:5173/**

---

## 主要 API 端點

| 方法 | 路徑 | 說明 |
|---|---|---|
| `GET` | `/api/health` | 健康檢查與免責聲明 |
| `POST` | `/api/dxf/upload` | 上傳並解析 `.dxf` 平面圖 |
| `GET` | `/api/dxf/workspace-files` | 列出工作區內的 `.dxf` 圖檔 |
| `POST` | `/api/dxf/load-workspace` | 載入指定工作區 `.dxf` |
| `POST` | `/api/dxf/load-sample/{name}` | 載入內建範例（`sample_2br` / `sample_3br`） |
| `POST` | `/api/dxf/calibrate` | 兩點距離比例校正 |
| `POST` | `/api/rooms/recognize` | 自動辨識房間多邊形與面積 |
| `GET` | `/api/layout/catalog` | 取得 36 種標準家具型錄 |
| `POST` | `/api/layout/generate` | 生成 3–5 種 AI 家具配置方案 |
| `POST` | `/api/layout/validate` | 執行 Shapely 幾何碰撞與淨空驗證 |
| `GET/POST` | `/api/projects` | SQLite 專案列表與儲存 |
| `POST` | `/api/export/dxf` | 匯出保留原圖層的可編輯 `.dxf` |
| `POST` | `/api/export/pdf` | 匯出精準比例向量 `.pdf` |

---

## 測試與建置

**後端整合測試（涵蓋 DXF 解析、OCS/MTEXT 處理、房間辨識、AI 5 策略生成、碰撞驗證、SQLite 重載、DXF round-trip、PDF 比例量測）：**
```powershell
cd backend
.venv\Scripts\python.exe -m pytest tests -v
```

**前端型別檢查與生產建置：**
```powershell
cd frontend
npx.cmd tsc --noEmit
npm.cmd run build
```

---

## 注意事項與授權
- 使用者上傳或工作區既有之 `.dxf` 建築原檔不會被直接覆寫；底圖清理與家具配置均獨立保存於專案資料中。
- 幾何驗證功能僅供空間配置參考，**不代表任何地區建築法規合規認證**。
- 本專案可完全於本機離線運作，LLM API Key（OpenAI / Gemini）為選填功能。
