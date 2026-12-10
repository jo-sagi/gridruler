# 格子引きツール（Webアプリ版）

画像（JPG / PNG / WebP / HEIC / SVG など）や PDF に、左上を基準とした正方形の格子線・余白番号・下部テキストを重ねて PNG で書き出せる、ブラウザ完結の Web アプリです。

Python 版 `grid.py` と同等の計算ロジックをクライアントサイド（HTML5 Canvas + PDF.js + heic-to）で実装しており、**画像は外部サーバーに一切送信されず、お使いのブラウザ内だけで処理されます**。

## 主な機能

- **2通りの格子サイズ指定**（どちらも小数対応・正方形マス）
  - **格子の数で指定**: 横・縦の 2 欄（片方を入力するともう一方が縦横比から自動入力されます）
  - **間隔と画像幅で指定**: 格子の間隔・画像の横幅・画像の縦幅（横幅・縦幅の一方を入力するともう一方が自動入力されます）
- **1px 許容誤差と端マスの処理**: 画像の整数丸め誤差（最大 1px / マスの 2%）は割り切れたものとみなし、途中までしかない端マスには格子線のみを引いて番号を省きます
- **外枠なしのすっきりした格子**: 画像の内側の区切り線のみを描画し、画像の4辺の外枠には格子線を引きません
- **見た目の調整**: 格子の色（カラーパレット〔2Dマップ・色相バー・R/G/Bスライダー〕・プリセット 8 色）、線の太さ（自動 / px指定）
- **下部テキスト**: 複数行対応・中央そろえ・幅に収まるよう自動縮小・文字サイズ指定（Noto Sans JP）
- **PDF 対応**: ページ指定・解像度（DPI）指定（PDF.js + 日本語 CMap 対応）
- **操作性**: ダークモード／ライトモード切替、ドラッグ＆ドロップ、クリップボード貼付（`Ctrl+V`）、リアルタイムプレビュー、上下左右スクロール・ドラッグ移動・ズーム（`Ctrl+ホイール` / ダブルクリック）、PNG ダウンロード／クリップボードコピー

## ファイル構成

- `index.html` — アプリ本体
- `styles.css` — スタイルシート
- `grid-engine.js` — 格子計算・Canvas 描画エンジン
- `app.js` — UI・ファイル／PDF読込・プレビュー操作・PNG書き出し
- `.nojekyll` — GitHub Pages の静的配信設定

## ローカルでの確認方法

ビルド不要です。`index.html` をそのままブラウザで開くだけで動作します。

## GitHub Pages への公開手順

### 方法 A：ブラウザからアップロードする（一番簡単）

1. GitHub にログインし、新しいリポジトリを作成します（例: `koushi-grid-tool`、無料プランでは **Public** を選択）。
2. リポジトリ画面で **「uploading an existing file」**（または `Add file` → `Upload files`）を開き、このフォルダ内のファイル一式（`index.html`, `styles.css`, `grid-engine.js`, `app.js`, `.nojekyll`, `README.md`）をドラッグ＆ドロップして **Commit changes** を押します。
3. リポジトリ上部の **Settings** → 左メニューの **Pages** を開きます。
4. **Build and deployment** の Source を **Deploy from a branch** にし、Branch を `main` / `/ (root)` にして **Save** を押します。
5. 1〜2 分ほど待つと、ページ上部に公開 URL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）が表示されます。

### 方法 B：Git コマンドで公開する

```bash
git init
git add .
git commit -m "Initial commit: grid web app"
git branch -M main
git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
git push -u origin main
```

その後、GitHub リポジトリの **Settings → Pages** で `main` ブランチの `/ (root)` を選択して保存してください。
