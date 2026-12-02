# Gemini × Antigravity Hub 設計書

> 対象リポジトリ: `nuetaro/gemini-antigravity-hub`  
> 公開 URL: https://nuetaro.github.io/gemini-antigravity-hub/

---

## 1. 設計コンセプトと非機能要件

本アプリケーションは、**「Gemini で思考・要件を練り、Antigravity で実装・検証し、成果物とドキュメントを資産として蓄積・再レビューする」** という反復開発ループを 1 画面で支えるワークスペースです。

### 設計原則

1. **完全ゼロ依存（Zero Dependency）**: 外部ライブラリ・ビルドツール・フレームワークに依存せず、ブラウザ標準の HTML5 / CSS3 / ES Modules のみで完結させ、長期保守性と即時起動性を担保する。
2. **ローカルファースト＆プライバシー保護**: すべてのプロジェクトデータ・認証情報はクライアントブラウザ内に閉じて管理し、アプリ専用バックエンドを持たない。
3. **API キー世代・提供形態への柔軟な追従**: Google AI Studio（`AIza...` / `AQ.`）と Vertex AI Express Mode（`AQ.`）の双方でシームレスに動作し、API キー未設定時でもデモモードで全画面を確認できる。
4. **高い視認性と作業集中性**: Warm Editorial Studio パレット（ライト / ダーク両対応）を採用し、長時間の壁打ち・Markdown 編集でも疲れにくいタイポグラフィと情報階層を保つ。

---

## 2. システムアーキテクチャ

```mermaid
flowchart LR
  User["ユーザー (Browser)"] --> UI["js/app.js<br/>SPA Controller & Views"]
  UI --> MD["js/markdown.js<br/>Safe Markdown Renderer"]
  UI --> Store["js/store.js<br/>State & localStorage"]
  UI --> Gemini["js/gemini.js<br/>Dual-Key API Client & Generators"]

  Store <--> LS[("Browser localStorage<br/>gemini_antigravity_hub_v1")]

  Gemini -->|"AQ. (Auto / Vertex Express)"| Vertex["aiplatform.googleapis.com<br/>v1/publishers/google/models/..."]
  Gemini -->|"AIza... / AQ. Fallback / AI Studio"| Studio["generativelanguage.googleapis.com<br/>v1beta/models/..."]
  Gemini -->|"Optional Issue Publish"| GitHub["api.github.com<br/>/repos/{owner}/{repo}/issues"]
```

### モジュール責務一覧

| ファイル | 役割 | 主なエクスポート |
| :--- | :--- | :--- |
| `index.html` | アプリシェル、メタ情報（SEO/OGP）、モジュール読込 | — |
| `css/styles.css` | デザイントークン（CSS Custom Properties）、Light/Dark テーマ、レスポンシブレイアウト | — |
| `js/markdown.js` | XSS エスケープ済み Markdown→HTML 変換（見出し・表・コードブロック＋コピーボタン・チェックリスト・引用・リンク検証） | `escapeHtml`, `formatInline`, `renderMarkdown` |
| `js/store.js` | ドメイン定数、状態スキーマ、正規化、`localStorage` 永続化、秘密情報を除外したバックアップ生成 | `STORAGE_KEY`, `CHAT_MODES`, `DOC_TYPES`, `HANDOFF_TYPES`, `ENDPOINT_MODES`, `loadState`, `saveState`, `createSafeBackupPayload` |
| `js/gemini.js` | API キー形式判定、エンドポイントルーティング＆自動フォールバック、エラー診断、デモモード応答、依頼パッケージ生成、ドキュメント生成、GitHub Issue 起票 | `detectApiKeyInfo`, `resolveEndpointPlan`, `callGeminiAPI`, `testGeminiConnection`, `sendGeminiChat`, `generateHandoffPackage`, `generateProjectDocument`, `createGitHubIssue` |
| `js/app.js` | 画面描画（Sidebar / Topbar / Chat / Handoff / Docs / Settings Modal）、イベント委譲、キーボード操作、ファイル入出力 | `initApp` |

---

## 3. `AIza...` / `AQ.` API キー両対応ルーティング設計

Google の Gemini API では、以下の複数種類の API キーが混在します。

| キー接頭辞 | 発行元・種別 | 対象エンドポイント |
| :--- | :--- | :--- |
| `AIza...` | Google AI Studio 標準 API キー | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` |
| `AQ....` | Vertex AI Express Mode API キー | `https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:generateContent` |
| `AQ....` | Google AI Studio 認証キー（Auth Key） | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` |

### ルーティングおよびフォールバックアルゴリズム

`js/gemini.js` の `resolveEndpointPlan(apiKey, model, endpointMode)` と `callGeminiAPI(...)` は次の手順で通信先を決定します。

```mermaid
flowchart TD
  Start["API 呼び出し開始"] --> ModeCheck{"endpointMode 設定"}
  ModeCheck -->|"ai_studio"| StudioOnly["Gemini Developer API のみ試行"]
  ModeCheck -->|"vertex_express"| VertexOnly["Vertex AI Express のみ試行"]
  ModeCheck -->|"auto (デフォルト)"| PrefixCheck{"キー接頭辞が AQ. か？"}

  PrefixCheck -->|"No (AIza...等)"| StudioOnly
  PrefixCheck -->|"Yes (AQ....)"| TryVertex["1. Vertex AI Express へ POST"]
  TryVertex --> VertexRes{"HTTP 200?"}
  VertexRes -->|"Yes"| Success["応答を返却"]
  VertexRes -->|"No (400/401/403/404)"| FallbackStudio["2. Gemini Developer API へ自動フォールバック"]
  FallbackStudio --> StudioRes{"HTTP 200?"}
  StudioRes -->|"Yes"| Success
  StudioRes -->|"No"| Diagnose["diagnoseApiError で日本語診断メッセージ生成"]
```

### 互換性確保のための細部設計

1. **明示的 `role` フィールドの付与**: Vertex AI REST API では `contents[]` の各要素に `role: "user"` / `"model"` の明示が必須であるため、`callGeminiAPI` 内で常に正規化して送信する。
2. **認証パラメータの正しい伝達**: ネイティブ `:generateContent` エンドポイントに対して誤って `Authorization: Bearer` を使わず、`?key=<encodedKey>` を使用する（ブラウザからのクロスオリジン `fetch` でも追加プリフライトなしで両ホストへ通る）。
3. **明示的エンドポイント指定の提供**: `AQ.` 形式の AI Studio キーを毎回 1 リクエストで高速に呼び出したいユーザー向けに、設定画面で `Gemini Developer API` / `Vertex AI Express Mode` を固定選択できる。
4. **接続診断（`testGeminiConnection`）**: 実際に到達したエンドポイント名・レイテンシ（ms）・応答スニペット、または HTTP ステータス別の原因と対処方針（400 / 401 / 403 / 404 / 429）を表示する。

---

## 4. データモデル設計

状態全体は単一の JSON オブジェクトとして `localStorage` のキー `gemini_antigravity_hub_v1` に保存されます。

```json
{
  "version": 1,
  "activeProjectId": "proj_xxx",
  "settings": {
    "geminiApiKey": "",
    "endpointMode": "auto",
    "model": "gemini-2.5-flash",
    "githubRepo": "",
    "githubToken": "",
    "theme": "light"
  },
  "projects": [
    {
      "id": "proj_xxx",
      "title": "プロジェクト名",
      "context": "前提コンテキスト・制約",
      "createdAt": "ISO-8601",
      "updatedAt": "ISO-8601",
      "messages": [
        { "id": "msg_xxx", "role": "user | assistant", "mode": "brainstorm | deepdive | plan | review", "content": "Markdown", "createdAt": "ISO-8601" }
      ],
      "handoffs": [
        { "id": "ho_xxx", "title": "依頼タイトル", "type": "app | docs | research | refactor", "status": "draft | sent | done", "docChecks": ["readme"], "githubIssueUrl": "", "content": "Markdown", "createdAt": "ISO-8601" }
      ],
      "documents": [
        { "id": "doc_xxx", "type": "readme | requirements | architecture | user_guide | ops_runbook | decision_log | memo | custom | imported", "title": "文書タイトル", "filename": "docs/example.md", "content": "Markdown", "updatedAt": "ISO-8601" }
      ],
      "deliverables": [
        { "id": "deliv_xxx", "title": "成果物名", "kind": "app | repo | doc | other", "url": "https://...", "notes": "検証メモ", "createdAt": "ISO-8601" }
      ]
    }
  ]
}
```

### データ整合性と互換性

- `loadState()` / `normalizeProject()` により、旧バージョンや手動編集されたバックアップ JSON を読み込んだ際も欠損配列・設定キーを安全にデフォルト値で補完する。
- `createSafeBackupPayload()` により、JSON エクスポート時には必ず `geminiApiKey` と `githubToken` を空文字へ置換する。

---

## 5. セキュリティ設計

| 脅威・リスク | 対策 |
| :--- | :--- |
| **XSS（クロスサイトスクリプティング）** | `markdown.js` の `escapeHtml()` で全てのユーザー入力・AI 応答を HTML エスケープしてから Markdown 変換を実行。リンクは `https?://` のみ許可し、`javascript:` URI を遮断。すべての外部リンクに `rel="noopener noreferrer"` を付与。 |
| **API キー / Token の誤共有** | 設定画面のパスワードマスク表示＋表示切替。JSON エクスポート時に `geminiApiKey` と `githubToken` を自動除去。リポジトリ内にシークレットを含めない。 |
| **不要な第三者通信** | 外部 CDN スクリプトやトラッキングを一切読み込まない。通信先はユーザーの明示的操作による Google API / GitHub API のみ。 |

---

## 6. テストおよび CI/CD（GitHub Pages デプロイ）

### 自動テスト（`tests/hub.test.mjs`）

Node.js 標準の `node:test` と `node:assert/strict` を用いて、外部依存なしで以下を自動検証します。

- Markdown レンダラーの XSS 防御・リンクサニタイズ・表/コードブロック/チェックリスト出力
- `store.js` の永続化・復元・バックアップ時の秘密情報除去
- `gemini.js` の `AIza...` / `AQ.` キー判定、エンドポイント解決、`AQ.` 403 時の Vertex→AI Studio 自動フォールバック、Vertex 直接成功ケース
- オフラインデモ応答・依頼パッケージ生成・設計書テンプレート生成
- GitHub Issue 起票の入力バリデーションおよびリクエスト構築

### GitHub Pages 配信構成

本アプリはビルド工程を持たない純粋な静的サイト（Pure HTML / CSS / ES Modules）であるため、GitHub Pages のブランチ配信（`gh-pages` ブランチのルート `/`＋`.nojekyll`）で常時公開しています。

- **公開 URL**: https://nuetaro.github.io/gemini-antigravity-hub/
- **`.nojekyll`**: Jekyll 変換を無効化し、すべての静的アセットと ES Modules をそのまま配信します。
- **更新手順**: テスト（`node --test tests/*.test.mjs`）実行後、変更を `gh-pages` ブランチへ反映すると GitHub Pages が自動で再デプロイされます。

---

## 7. 今後の拡張ポイント

- **SSE ストリーミング応答**: `:streamGenerateContent?alt=sse` を利用した逐次描画および生成中断（AbortController）対応。
- **IndexedDB 移行**: プロジェクト数・添付ドキュメント肥大化に備えた大容量ローカルストレージ対応。
- **ZIP 一括エクスポート**: プロジェクト配下の複数 Markdown ドキュメントをディレクトリ構造ごと一括ダウンロードする機能。
