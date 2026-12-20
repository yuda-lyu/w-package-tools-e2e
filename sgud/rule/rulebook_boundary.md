# 規則帳本:`itemsUnionBox` 之可見邊界判定(`fit`)

編列依據:Gitea issue #368(使用端:連結樣式按鈕之紅框壓字;按鈕依標籤一律判為有邊界,與同外觀之 span 框法不同)與修正(2026-12-20)。分檔索引見 `sgud/rule/rulebook.md`。圖形內容(svg/canvas)之規則另見該檔 §7。

## 1. 元素分類(`hasBoundary`)

原則:**同一外觀同一框法**——有無可見邊界看計算後樣式,不看標籤;不看樣式者僅限像素本身即可見範圍、或由瀏覽器原生繪製而樣式上看不出者。

| 類 | 元素 | 判法 | 理由 |
|---|---|---|---|
| R-BD-1 一律有邊界 | `img`、`svg`、`canvas`、`video`、`input type=image` | 不看樣式 | 像素本身即可見範圍 |
| R-BD-2 一律有邊界 | `input` 之 `checkbox`／`radio`／`range`／`color`,且計算後 `appearance` 非 `none` | 不看樣式 | 瀏覽器原生繪製,樣式上無框無底仍畫出(勾選框、單選鈕之計算後樣式即為無框、透明底) |
| R-BD-3 依樣式 | 其餘一切元素:`button`、`input` 之其他 type(含 `button`／`submit`／`reset`／`file`)、`select`、`textarea`、`appearance:none` 之 R-BD-2 四型 | 背景圖、陰影、底色異於背後底色(任一通道差 > 8)、至少三邊可見之邊框 | 瀏覽器預設樣式本就有底色或邊框,故未改樣式之控制項框法不變 |

## 2. 無邊界之表單控制項

| 列 | 規則 |
|---|---|
| R-BD-4 | 無邊界之 `input`／`select`／`textarea` 仍是可見內容:值、占位字、選項文字不是 DOM 節點,取不到文字行框 |
| R-BD-5 | 其可見範圍:`input` `button`／`submit`／`reset` 取內容盒(邊框與內距之內;寬或高 ≤ 0 即無可見內容),同 `<button>` 之取文字;其餘取元素框(下拉箭頭等原生裝飾畫在內距,取內容盒會切掉) |
| R-BD-6 | 撐滿浮層面板寬或高之控制項屬結構性元素,不計入面板內容(同既有結構規則) |
| R-BD-7 | 浮層之命中測試(`legacyContentAt`):表單控制項一律算框外內容;按鈕內之 `::before`／`::after` 圖示(icon font)算內容(命中點落在無文字之元素上);按鈕外之偽元素圖示維持不算 |
| R-BD-8 | 目標本身無邊界者量可見內容外擴 `inkPad`;可見內容恰為單一有邊界後代者不外擴(既有規則)。故只含一個無框欄位之透明容器為外擴(與直接框該欄位相同) |

## 3. 已知限制

- 無框欄位之內距大時,框在元素框外 `inkPad`(非值文字外),屬有意取捨:值文字不可量,元素框必不切到原生裝飾。
- `file` 欄之瀏覽器內建鈕與檔名不細分,取整個元素框。
- `progress`、`meter`、`audio` 等原生繪製元素未列入 R-BD-2(改前亦依樣式判定,行為不變)。
- `outline` 不列入邊界判定(舊規則同)。

## 4. 對應測試

`test/e2e-itemsUnionBoxBoundary.test.mjs`(真 Chromium 幾何斷言,無標準圖;標題前綴):

| 前綴 | 對應 |
|---|---|
| `[BX01]`～`[BX04]` | R-BD-3 之 `button`(連結樣式、有邊界、無邊界、圖示鈕) |
| `[BX05]` | R-BD-3、R-BD-5 之輸入欄、下拉、多行欄 |
| `[BX06]`、`[BX07]` | R-BD-1、R-BD-2 與 `appearance:none`、`file` |
| `[BX08]` | R-BD-5 之 input 按鈕內容盒 |
| `[BX09]`、`[BX10]` | R-BD-4、R-BD-6、R-BD-8 |
| `[BX11]`、`[BX12]` | R-BD-7(浮層命中測試) |
| `[BX13]` | 相鄰項之無框圖示鈕 |
| `[BX14]` | 偽元素圖示須有寬有高才算可見內容、無偽元素之空元素不算(改前即如此,守門) |

改動 `hasBoundary`、`isSelfDrawn`、`controlRect` 或 `legacyContentAt` 時跑:本檔、`e2e-itemsUnionBoxGraphics`、`e2e-captureEquivalence`(經 `quiet-run --lock`)。

## 5. 變更紀錄

- **2026-12-20(issue #368)**:`button`、`input`、`select`、`textarea` 移出「依標籤一律有邊界」之清單,改依 R-BD-1～R-BD-3;新增 R-BD-4～R-BD-7 使無框控制項不因此自內容範圍消失。無 API 不相容變更;**會動使用端標準圖像素**(框幾何類):框住無框按鈕或欄位、含之之透明容器、或其鄰項之圖。`graphics:false` 不回復舊判定。README §5。
