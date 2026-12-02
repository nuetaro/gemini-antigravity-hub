# Gemini × Antigravity Hub

**Gemini との壁打ち・課題深掘りから、Antigravity への依頼パッケージ自動生成、アプリ成果物・ドキュメントの一元管理までを 1 画面で完結できるゼロ依存 Web アプリケーションです。**

🌐 **公開 URL（GitHub Pages）**: https://nuetaro.github.io/gemini-antigravity-hub/

---

## 主な特徴

- **完全ゼロ依存 & ビルド不要**: Pure HTML / CSS / Vanilla JS（ES Modules）のみで動作。npm ビルドやバックエンドサーバーなしで、GitHub Pages やローカル環境から即座に利用できます。
- **`AIza...` / `AQ.` API キー両対応（自動判別＋フォールバック）**:
  - Google AI Studio の標準キー（`AIza...`）および認証キー（`AQ.`）
  - Google Cloud Vertex AI Express Mode の API キー（`AQ.`）
  - エンドポイント自動判別＆フォールバックに加え、設定画面からの明示的切替・接続テスト診断に対応しています。
- **API キー未設定でも試せるデモモード**: 初回アクセス時からサンプルプロジェクト・デモ応答・オフラインテンプレート生成で全ワークフローを体験できます。
- **3 ステップ統合ワークフロー**:
  1. **Gemini 壁打ちチャット**: 4 つの思考モード（壁打ち・アイデア出し / 課題の深掘り / 対策・仕様立案 / レビュー・改善）、前提コンテキスト、クイックプロンプト、回答のドキュメント保存。
  2. **Antigravity 依頼パッケージ自動生成**: 会話履歴と前提コンテキストから、Antigravity へそのまま貼り付けられる構造化 Markdown 依頼書を生成。同時作成ドキュメント指定、ステータス管理（下書き / 依頼中 / 完了）、ワンクリックコピー、`.md` ダウンロード、任意の GitHub Issue 起票に対応。
  3. **成果物・ドキュメント一元管理**: README / 要件定義書 / 設計書 / 利用ガイド / 運用手順書 / 意思決定ログ（ADR）の自動生成・編集・`.md` 読込/保存に加え、成果物レジストリから 1 クリックで「Gemini でレビュー」へ循環できます。
- **クライアント完結のプライバシー設計**: データと API キーはブラウザの `localStorage` にのみ保存され、外部サーバーへ送信されません（通信先は Google の Gemini / Vertex AI API および任意設定時の GitHub API のみ）。JSON バックアップ出力時は API キーと GitHub Token を自動で除外します。

---

## クイックスタート

### 1. GitHub Pages でそのまま使う（推奨）

1. https://nuetaro.github.io/gemini-antigravity-hub/ を開きます。
2. まずはデモモードのまま「サンプル：社内ナレッジ検索ミニアプリ企画」で壁打ち〜依頼パッケージ生成〜ドキュメント管理の操作感を試せます。
3. 実際の Gemini API を使う場合は、左下 **「設定」** を開き、`AIza...` または `AQ.` で始まる API キーを入力して **「接続テスト」→「設定を保存」** を実行します。

### 2. ローカル環境で起動する

ES Modules を使用しているため、ローカルで起動する場合は任意の簡易 HTTP サーバー経由で開きます。

```bash
git clone https://github.com/nuetaro/gemini-antigravity-hub.git
cd gemini-antigravity-hub

# Python 3 を使う場合
python3 -m http.server 8080

# または Node.js (npx) を使う場合
npx serve .
```

起動後、ブラウザで `http://localhost:8080` を開いてください。

### 3. テストの実行

Node.js 22 以降の組み込みテストランナーでゼロ依存テストを実行できます。

```bash
node --test tests/*.test.mjs
```

---

## ディレクトリ構成

```text
gemini-antigravity-hub/
├── index.html                        # エントリーポイント（セマンティック HTML5 / OGP）
├── assets/
│   └── favicon.svg                   # ブランド SVG アイコン
├── css/
│   └── styles.css                    # Warm Editorial Studio デザインシステム（Light / Dark）
├── js/
│   ├── app.js                        # UI コントローラー・イベント管理・レンダリング
│   ├── gemini.js                     # Gemini / Vertex AI API クライアント（AIza.../AQ. 両対応）＆生成器
│   ├── markdown.js                   # XSS 対策済みゼロ依存 Markdown レンダラー
│   └── store.js                      # 状態管理・localStorage 永続化・サンプルデータ・安全なバックアップ
├── tests/
│   └── hub.test.mjs                  # Node.js 組み込みテストスイート
├── docs/
│   ├── DESIGN.md                     # アーキテクチャ・設計書
│   └── USER_GUIDE.md                 # 詳細利用ガイド・トラブルシューティング
├── .github/
│   └── workflows/
│       └── deploy-pages.yml          # 自動テスト ＆ GitHub Pages デプロイワークフロー
├── LICENSE                           # MIT License
└── README.md
```

---

## ドキュメント

- 📐 **[設計書（docs/DESIGN.md）](./docs/DESIGN.md)** — システム構成、データモデル、`AIza...`/`AQ.` デュアルキーのルーティング＆フォールバック設計、セキュリティ設計、CI/CD パイプライン
- 📘 **[利用ガイド（docs/USER_GUIDE.md）](./docs/USER_GUIDE.md)** — API キー取得・設定方法、壁打ち〜Antigravity 依頼〜レビュー循環の実践ワークフロー、バックアップと復元、トラブルシューティング

---

## ライセンス

[MIT License](./LICENSE)
