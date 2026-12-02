/**
 * Gemini API client (AIza... & AQ. dual API key support with automatic fallback),
 * Demo Mode fallback synthesizer, Antigravity Handoff Package generator,
 * Project Document generator, and optional GitHub Issue publisher.
 */

import { CHAT_MODES, DOC_TYPES, HANDOFF_TYPES } from './store.js';

export function getMode(modeId) {
  return CHAT_MODES.find((m) => m.id === modeId) || CHAT_MODES[0];
}

export function getDocType(docTypeId) {
  return DOC_TYPES.find((d) => d.id === docTypeId) || DOC_TYPES[0];
}

export function getHandoffType(typeId) {
  return HANDOFF_TYPES.find((h) => h.id === typeId) || HANDOFF_TYPES[0];
}

/**
 * Inspect API key prefix to classify AIza (AI Studio Standard Key) vs AQ. (Auth / Vertex Express Key).
 */
export function detectApiKeyInfo(apiKey) {
  const clean = (apiKey || '').trim();
  if (!clean) {
    return {
      kind: 'none',
      shortLabel: '未設定（デモモード）',
      detailLabel: 'APIキー未設定 — デモモードで動作中',
    };
  }
  if (clean.startsWith('AQ.')) {
    return {
      kind: 'aq',
      shortLabel: 'AQ. キー',
      detailLabel: 'AQ. 認証キー検出（Vertex AI Express / AI Studio 両対応・自動フォールバック）',
    };
  }
  if (clean.startsWith('AIza')) {
    return {
      kind: 'aiza',
      shortLabel: 'AIza キー',
      detailLabel: 'AIza 標準キー検出（Gemini Developer API / AI Studio）',
    };
  }
  return {
    kind: 'custom',
    shortLabel: 'カスタムキー',
    detailLabel: 'その他形式のキー（Gemini Developer API へ送信）',
  };
}

/**
 * Build candidate endpoint plan for a given API key, model, and endpointMode.
 * Never sends API keys as Authorization: Bearer (native generateContent uses ?key=).
 */
export function resolveEndpointPlan(apiKey, model = 'gemini-2.5-flash', endpointMode = 'auto') {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = encodeURIComponent((model || 'gemini-2.5-flash').trim());
  const encodedKey = encodeURIComponent(cleanKey);

  const vertexExpress = {
    id: 'vertex_express',
    label: 'Vertex AI Express (aiplatform.googleapis.com)',
    url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${cleanModel}:generateContent?key=${encodedKey}`,
  };

  const aiStudio = {
    id: 'ai_studio',
    label: 'Gemini Developer API (generativelanguage.googleapis.com)',
    url: `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${encodedKey}`,
  };

  if (endpointMode === 'vertex_express') {
    return [vertexExpress];
  }
  if (endpointMode === 'ai_studio') {
    return [aiStudio];
  }

  // auto mode:
  // - AQ. keys can be bound to either Vertex AI Express or AI Studio Auth Keys.
  //   Try Vertex AI Express first, then automatically fall back to Gemini Developer API on 400/401/403/404.
  // - AIza... keys always target Gemini Developer API.
  if (cleanKey.startsWith('AQ.')) {
    return [vertexExpress, aiStudio];
  }
  return [aiStudio];
}

/**
 * Backwards-compatible primary endpoint resolver.
 */
export function resolveGeminiEndpoint(apiKey, model = 'gemini-2.5-flash', endpointMode = 'auto') {
  return resolveEndpointPlan(apiKey, model, endpointMode)[0].url;
}

export function diagnoseApiError(status, rawMessage, apiKey, endpointId) {
  const keyInfo = detectApiKeyInfo(apiKey);
  if (status === 400) {
    return `リクエストまたはAPIキー形式が無効です（HTTP 400: ${rawMessage}）。キーのコピー漏れやモデル名を確認してください。`;
  }
  if (status === 401) {
    return `認証に失敗しました（HTTP 401: ${rawMessage}）。${
      keyInfo.kind === 'aq'
        ? 'AQ.キーのバインド先（AI Studio / Vertex AI）とエンドポイント設定を確認してください。'
        : 'APIキーが有効か確認してください。'
    }`;
  }
  if (status === 403) {
    return `権限エラーです（HTTP 403: ${rawMessage}）。APIキーの制限設定または対象API（${endpointId}）の有効化状態を確認してください。`;
  }
  if (status === 404) {
    return `指定されたモデルが見つかりません（HTTP 404: ${rawMessage}）。モデル名（例: gemini-2.5-flash）を確認してください。`;
  }
  if (status === 429) {
    return `レート制限またはクォータ上限に達しました（HTTP 429: ${rawMessage}）。少し待ってから再試行してください。`;
  }
  return `Gemini APIエラー（HTTP ${status || 'Network'}: ${rawMessage}）`;
}

async function postGenerateContent(endpoint, body, fetchImpl = fetch) {
  const res = await fetchImpl(endpoint.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error?.message) errMsg = data.error.message;
    } catch {
      // ignore json parse error
    }
    const err = new Error(errMsg);
    err.status = res.status;
    err.endpointId = endpoint.id;
    err.endpointLabel = endpoint.label;
    throw err;
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!text) {
    throw new Error('Gemini APIから有効なテキスト応答が返りませんでした。');
  }
  return {
    text: text.trim(),
    endpointId: endpoint.id,
    endpointLabel: endpoint.label,
    usageMetadata: data?.usageMetadata || null,
  };
}

export async function callGeminiAPI({
  apiKey,
  model = 'gemini-2.5-flash',
  endpointMode = 'auto',
  systemInstruction,
  contents,
  temperature = 0.7,
  fetchImpl = fetch,
}) {
  const cleanKey = (apiKey || '').trim();
  const plan = resolveEndpointPlan(cleanKey, model, endpointMode);

  // Ensure every content turn has an explicit role (required by Vertex AI, accepted by AI Studio)
  const normalizedContents = (contents || []).map((c) => ({
    role: c.role || 'user',
    parts: c.parts,
  }));

  const body = {
    contents: normalizedContents,
    generationConfig: {
      temperature,
    },
  };

  if (systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  let lastError = null;
  for (let idx = 0; idx < plan.length; idx++) {
    const candidate = plan[idx];
    try {
      return await postGenerateContent(candidate, body, fetchImpl);
    } catch (err) {
      lastError = err;
      const canFallback = idx < plan.length - 1 && [400, 401, 403, 404].includes(err.status);
      if (!canFallback) {
        const friendly = new Error(diagnoseApiError(err.status, err.message, cleanKey, candidate.id));
        friendly.status = err.status;
        friendly.endpointId = candidate.id;
        throw friendly;
      }
    }
  }

  const friendly = new Error(
    diagnoseApiError(lastError?.status, lastError?.message || 'Unknown error', cleanKey, lastError?.endpointId)
  );
  friendly.status = lastError?.status;
  throw friendly;
}

export async function testGeminiConnection({
  apiKey,
  model = 'gemini-2.5-flash',
  endpointMode = 'auto',
  fetchImpl = fetch,
}) {
  if (!apiKey?.trim()) {
    throw new Error('APIキーを入力してください。');
  }
  const start = Date.now();
  const result = await callGeminiAPI({
    apiKey: apiKey.trim(),
    model,
    endpointMode,
    contents: [{ role: 'user', parts: [{ text: '接続テストです。「OK」とだけ返答してください。' }] }],
    temperature: 0,
    fetchImpl,
  });
  return {
    reply: result.text,
    endpointId: result.endpointId,
    endpointLabel: result.endpointLabel,
    latencyMs: Date.now() - start,
    keyInfo: detectApiKeyInfo(apiKey),
  };
}

export function buildDemoChatReply({ project, modeId, userText }) {
  const mode = getMode(modeId);
  const snippet = userText.length > 70 ? `${userText.slice(0, 70)}...` : userText;

  if (modeId === 'deepdive') {
    return `> *[デモモード応答 — 設定画面でGemini APIキー（AIza... / AQ.）を登録すると実際のGeminiが応答します]*

「${snippet}」について、**課題の深掘り**の観点で整理しました。

### 1. 想定される根本原因
- **構造的なボトルネック**：情報が複数の場所・ツールに分散し、判断コストが上がっている可能性
- **基準の曖昧さ**：完了条件や優先順位が言語化されていないため、手戻りが発生しやすい

### 2. 確認すべき問い
1. 一番困っているユーザー（または自分自身）は、どの瞬間に最もストレスを感じますか？
2. 現在の回避策（ワークアラウンド）は何ですか？

この整理をベースに、必要であれば右上の **「Antigravity依頼を生成」** からそのまま実装・検証タスクへ切り出せます。`;
  }

  if (modeId === 'plan') {
    return `> *[デモモード応答 — 設定画面でGemini APIキー（AIza... / AQ.）を登録すると実際のGeminiが応答します]*

「${snippet}」を踏まえた**対策・仕様案（MVP）**です。

### 推奨アプローチ
| ステップ | 内容 | 成果物 |
| :--- | :--- | :--- |
| Step 1 | コア機能のみに絞った最小プロトタイプ構築 | 動作するアプリ / ツール |
| Step 2 | 利用手順と設計意図のドキュメント整備 | README / 利用ガイド / 設計書 |
| Step 3 | 実運用フィードバックを反映して改善 | 改善タスク一覧 |

右上の **「Antigravity依頼を生成」** を押すと、この方針とこれまでの会話履歴をまとめた依頼パッケージを自動生成できます。`;
  }

  if (modeId === 'review') {
    return `> *[デモモード応答 — 設定画面でGemini APIキー（AIza... / AQ.）を登録すると実際のGeminiが応答します]*

「${snippet}」に対する**レビュー観点**を3点に絞って挙げます。

1. **初回利用時のハードル**：説明を読まなくても最初の1アクションが直感的に分かるか
2. **エッジケース**：入力が空・長文・エラー時の挙動が丁寧か
3. **ドキュメントとの整合性**：アプリの機能とREADME・利用ガイドの内容が一致しているか

優先的に直したい項目があれば、そのままAntigravityへの改修依頼パッケージにまとめられます。`;
  }

  return `> *[デモモード応答 — 設定画面でGemini APIキー（AIza... / AQ.）を登録すると実際のGeminiが応答します]*

**${mode.label}** モードで受け取りました（プロジェクト：${project.title}）。

「${snippet}」について、次の3つの切り口が考えられます。
- **案A（スピード重視）**：最小機能で今日中に動くプロトタイプを作り、触りながら改善する
- **案B（自動化重視）**：定型作業やドキュメント生成まで組み込み、継続利用の負荷を下げる
- **案C（共有重視）**：チームや他端末からもアクセスできるWebアプリ＋利用ガイドをセットで作る

どの方向で深掘りしましょうか？方向性が固まったら **「Antigravity依頼を生成」** で実装へ引き継げます。`;
}

export async function sendGeminiChat({ project, modeId, userText, settings }) {
  const mode = getMode(modeId);
  if (!settings?.geminiApiKey?.trim()) {
    await new Promise((r) => setTimeout(r, 260));
    return buildDemoChatReply({ project, modeId, userText });
  }

  const systemInstruction = [
    mode.systemHint,
    `プロジェクト名: ${project.title}`,
    project.context ? `前提コンテキスト:\n${project.context}` : '',
    '回答は日本語で、Markdownを使って読みやすく構造化してください。必要に応じてAntigravityへ実装依頼する際の観点も意識してください。',
  ]
    .filter(Boolean)
    .join('\n\n');

  const recentMessages = (project.messages || []).slice(-16);
  const contents = recentMessages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  contents.push({ role: 'user', parts: [{ text: userText }] });

  const result = await callGeminiAPI({
    apiKey: settings.geminiApiKey.trim(),
    model: settings.model,
    endpointMode: settings.endpointMode || 'auto',
    systemInstruction,
    contents,
  });
  return result.text;
}

export function buildLocalHandoffMarkdown({ project, handoffType, goalNote, docChecks }) {
  const typeObj = getHandoffType(handoffType);
  const selectedDocs = (docChecks || []).map(getDocType);
  const userMsgs = (project.messages || []).filter((m) => m.role === 'user');
  const assistantMsgs = (project.messages || []).filter((m) => m.role === 'assistant');

  const summaryLines = userMsgs.length
    ? userMsgs.slice(-5).map((m, idx) => `- **相談${idx + 1}**: ${m.content.replace(/\n+/g, ' ').slice(0, 140)}`)
    : ['- （まだチャット履歴がありません。下の依頼内容を直接編集してご利用ください）'];

  const latestInsights = assistantMsgs.length
    ? assistantMsgs[assistantMsgs.length - 1].content.slice(0, 420)
    : '（壁打ちの結論・合意事項をここに記載してください）';

  const docSection = selectedDocs.length
    ? selectedDocs.map((d) => `- [ ] \`${d.filename}\` — ${d.label}`).join('\n')
    : '- （必要に応じてREADME.mdを作成）';

  const recommendedCmd =
    handoffType === 'app' ? '/plan' : handoffType === 'refactor' ? '/grill-me' : '通常依頼';

  return `# Antigravity 依頼パッケージ: ${project.title}

- **依頼種別**: ${typeObj.label}
- **推奨の進め方**: ${
    recommendedCmd !== '通常依頼' ? `規模に応じて \`${recommendedCmd}\` を活用して設計合意後に着工` : 'そのまま着工'
  }

## 1. 背景・前提コンテキスト
${project.context || '（前提コンテキスト未設定）'}

## 2. これまでのGemini壁打ちサマリー
${summaryLines.join('\n')}

### 直近の整理・合意ポイント
${latestInsights}

## 3. 今回Antigravityにお願いしたいこと（何をどうしたいか）
${goalNote?.trim() || 'これまでの壁打ち内容を踏まえ、実用的なMVP（最小実用プロダクト）および成果物を構築してください。'}

## 4. 同時作成してほしいドキュメント
成果物の作成とあわせて、以下のドキュメントを漏れなく作成・更新してください。
${docSection}

## 5. 完了条件（チェックリスト）
- [ ] 要件を満たす成果物が動作・検証済みであること
- [ ] 指定したドキュメントが最新状態で生成されていること
- [ ] 利用開始手順と次の改善提案が簡潔にまとめられていること`;
}

export async function generateHandoffPackage({ project, handoffType, goalNote, docChecks, settings }) {
  if (!settings?.geminiApiKey?.trim()) {
    await new Promise((r) => setTimeout(r, 240));
    return buildLocalHandoffMarkdown({ project, handoffType, goalNote, docChecks });
  }

  const typeObj = getHandoffType(handoffType);
  const selectedDocs = (docChecks || []).map(getDocType);
  const transcript = (project.messages || [])
    .slice(-20)
    .map((m) => `[${m.role === 'user' ? 'ユーザー' : 'Gemini'}]: ${m.content}`)
    .join('\n\n');

  const prompt = `これまでのGeminiとの壁打ち履歴を元に、自律型AIコーディングエージェント「Antigravity」へそのまま渡せる構造化依頼パッケージをMarkdownで作成してください。

【プロジェクト名】
${project.title}

【前提コンテキスト】
${project.context || '特になし'}

【依頼種別】
${typeObj.label}

【ユーザーからの追加指示（何をどうしたいか）】
${goalNote || '特になし（会話履歴から最適な実施内容を抽出してください）'}

【同時作成を希望するドキュメント】
${selectedDocs.map((d) => `- ${d.filename} (${d.label})`).join('\n') || 'なし'}

【これまでの会話履歴】
${transcript || '会話履歴なし'}

以下の構成で、Antigravityが迷わず高品質に実装・ドキュメント生成できるよう具体的かつ簡潔に出力してください：
1. タイトル（# Antigravity 依頼パッケージ: ...）
2. 背景・課題と議論で決まったこと（箇条書き）
3. 依頼内容（何をどう作りたいか、機能要件・技術方針・制約）
4. 同時作成してほしいドキュメント指示（チェックリスト形式）
5. 完了条件・検証ポイント`;

  const result = await callGeminiAPI({
    apiKey: settings.geminiApiKey.trim(),
    model: settings.model,
    endpointMode: settings.endpointMode || 'auto',
    systemInstruction:
      'あなたは要件定義とAIエージェント向けプロンプト設計の専門家です。余計な前置きは書かず、依頼パッケージMarkdown本体のみを出力してください。',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  });
  return result.text;
}

export function buildLocalDocumentMarkdown({ project, docTypeId, extraContext }) {
  const docType = getDocType(docTypeId);
  const today = new Date().toISOString().slice(0, 10);
  const latestHandoff = project.handoffs?.[0]?.content || '';
  const summaryPoints = (project.messages || [])
    .filter((m) => m.role === 'user')
    .slice(-4)
    .map((m) => `- ${m.content.replace(/\n+/g, ' ').slice(0, 120)}`)
    .join('\n');

  if (docTypeId === 'readme') {
    return `# ${project.title}

> 最終更新日: ${today}

## 概要
${project.context || 'プロジェクトの概要を記載します。'}

${extraContext ? `## 補足・対象アプリ情報\n${extraContext}\n` : ''}
## 主な機能
${summaryPoints || '- Geminiとの壁打ちで決まったコア機能\n- ドキュメント生成・管理機能'}

## セットアップ & 起動方法
\`\`\`bash
# リポジトリを取得してディレクトリへ移動
git clone <repository-url>
cd <project-dir>

# 起動（静的Webアプリの場合は簡易HTTPサーバーで起動）
npx serve .
\`\`\`

## 関連ドキュメント
- \`docs/requirements.md\` — 要件定義書
- \`docs/architecture.md\` — アーキテクチャ設計書
- \`docs/user-guide.md\` — ユーザー利用ガイド`;
  }

  if (docTypeId === 'architecture') {
    return `# アーキテクチャ設計書: ${project.title}

> 最終更新日: ${today}

## 1. システム構成概要
${project.context || 'シンプルな構成で保守性と拡張性を両立します。'}

\`\`\`mermaid
flowchart LR
  User["ユーザー"] --> UI["フロントエンドUI"]
  UI --> Gemini["Gemini API（壁打ち・要約・文書生成）"]
  UI --> Storage["永続化ストレージ / LocalStorage"]
  UI --> Handoff["Antigravity 依頼パッケージ出力"]
\`\`\`

## 2. コンポーネント設計
- **UIレイヤー**：チャット・依頼パッケージ生成・成果物管理の3ビュー構成
- **AI連携レイヤー**：Gemini API呼び出し（AIza... / AQ. 両対応）とフォールバック処理
- **データ管理レイヤー**：プロジェクト・履歴・ドキュメントの保存とエクスポート

${extraContext ? `## 3. 対象アプリ固有の設計メモ\n${extraContext}\n` : ''}
## 4. 今後の拡張ポイント
- クラウド同期（GitHub / Firebase 等）
- チーム共有・権限管理`;
  }

  return `# ${docType.label}: ${project.title}

> 最終更新日: ${today} | ファイル名案: \`${docType.filename}\`

## 1. 背景・目的
${project.context || 'プロジェクトの背景・目的を記載します。'}

## 2. 会話・検討内容の要点
${summaryPoints || '- 検討事項をここに記載してください。'}

${extraContext ? `## 3. 対象アプリ・補足情報\n${extraContext}\n` : ''}
${latestHandoff ? `## 4. 最新の依頼内容（抜粋）\n${latestHandoff.slice(0, 600)}\n` : ''}
## 5. チェックリスト / 次のアクション
- [ ] 内容のレビューと不足項目の追記
- [ ] リポジトリの \`${docType.filename}\` へ保存`;
}

export async function generateProjectDocument({ project, docTypeId, extraContext, settings }) {
  if (!settings?.geminiApiKey?.trim()) {
    await new Promise((r) => setTimeout(r, 220));
    return buildLocalDocumentMarkdown({ project, docTypeId, extraContext });
  }

  const docType = getDocType(docTypeId);
  const transcript = (project.messages || [])
    .slice(-16)
    .map((m) => `[${m.role === 'user' ? 'ユーザー' : 'Gemini'}]: ${m.content}`)
    .join('\n\n');
  const latestHandoff = project.handoffs?.[0]?.content || '';

  const prompt = `以下のプロジェクト情報をもとに、実用的な「${docType.label}（想定ファイル名: ${docType.filename}）」をMarkdown形式で作成してください。

【プロジェクト名】
${project.title}

【前提コンテキスト】
${project.context || '特になし'}

【アプリ構成・補足メモ】
${extraContext || '特になし'}

【最新のAntigravity依頼パッケージ】
${latestHandoff || 'なし'}

【Geminiとの壁打ち履歴】
${transcript || 'なし'}

条件：
- そのままリポジトリに保存して使える品質で書くこと
- 設計書の場合は必要に応じてMermaid記法の図（flowchart等）を含めること
- 前置きは不要、ドキュメント本体のみ出力すること`;

  const result = await callGeminiAPI({
    apiKey: settings.geminiApiKey.trim(),
    model: settings.model,
    endpointMode: settings.endpointMode || 'auto',
    systemInstruction:
      'あなたは経験豊富なテクニカルライター兼ソフトウェアアーキテクトです。明快で実用的な日本語Markdownドキュメントを出力してください。',
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  });
  return result.text;
}

export async function createGitHubIssue({ repo, token, title, body, fetchImpl = fetch }) {
  const cleanRepo = (repo || '').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
  if (!cleanRepo || !cleanRepo.includes('/')) {
    throw new Error('設定画面でGitHubリポジトリ（例: owner/repo）を指定してください。');
  }
  if (!token?.trim()) {
    throw new Error('設定画面でGitHub Personal Access Token（repo権限）を設定してください。');
  }

  const res = await fetchImpl(`https://api.github.com/repos/${cleanRepo}/issues`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title,
      body,
      labels: ['antigravity-handoff'],
    }),
  });

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.message) msg = data.message;
    } catch {
      // ignore
    }
    throw new Error(`GitHub Issue作成に失敗しました: ${msg}`);
  }

  const data = await res.json();
  return { number: data.number, url: data.html_url };
}
