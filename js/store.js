/**
 * State management, persistence (localStorage), domain catalogs, and sample project seed data.
 */

export const STORAGE_KEY = 'gemini_antigravity_hub_v1';

export const CHAT_MODES = [
  {
    id: 'brainstorm',
    label: '壁打ち・アイデア出し',
    systemHint:
      'あなたは優秀なプロダクト戦略パートナーです。ユーザーのアイデアを広げ、別視点・落とし穴・面白い切り口を簡潔かつ構造的に提案してください。',
    quickPrompts: [
      'このアイデアの強みと弱い前提を3つずつ挙げて',
      '別のアプローチを3案比較表で出して',
      '最小構成（MVP）に絞るなら何から作るべき？',
    ],
  },
  {
    id: 'deepdive',
    label: '課題の深掘り',
    systemHint:
      'あなたは課題分析の専門家です。表面的な事象の裏にある根本原因（5 Whys）、制約条件、ステークホルダーの痛みを構造的に掘り下げてください。',
    quickPrompts: [
      'なぜそれが起きているのか根本原因を深掘りして',
      '見落としていそうなリスクと制約条件を洗い出して',
      '優先度（影響度×実現性）で課題を整理して',
    ],
  },
  {
    id: 'plan',
    label: '対策・仕様立案',
    systemHint:
      'あなたはテックリード兼PMです。これまでの議論を踏まえ、具体的な実施策、機能要件、データ設計、検証ステップを実装可能なレベルまで整理してください。',
    quickPrompts: [
      'ここまでの議論を機能要件と非機能要件に整理して',
      '実装ステップと検証基準をチェックリスト化して',
      'アプリと一緒に作成すべきドキュメント一覧を提案して',
    ],
  },
  {
    id: 'review',
    label: 'レビュー・改善',
    systemHint:
      'あなたは厳しくも建設的なレビュアーです。成果物やドキュメントの抜け漏れ、UXの課題、運用上の懸念点を具体的に指摘し、改善案を提示してください。',
    quickPrompts: [
      'ユーザー目線で使いにくくなりそうな点を指摘して',
      '運用・保守の観点で抜けている仕様を挙げて',
      '次のイテレーションで改善すべき優先トップ3を出して',
    ],
  },
];

export const DOC_TYPES = [
  { id: 'readme', label: 'README.md（概要・起動手順）', filename: 'README.md' },
  { id: 'requirements', label: '要件定義書', filename: 'docs/requirements.md' },
  { id: 'architecture', label: 'アーキテクチャ・設計書', filename: 'docs/architecture.md' },
  { id: 'user_guide', label: 'ユーザー利用ガイド', filename: 'docs/user-guide.md' },
  { id: 'ops_runbook', label: '運用・デプロイ手順書', filename: 'docs/operations.md' },
  { id: 'decision_log', label: '意思決定ログ（ADR）', filename: 'docs/decisions.md' },
];

export const HANDOFF_TYPES = [
  { id: 'app', label: 'アプリ・ツール開発' },
  { id: 'docs', label: 'ドキュメント作成・整備' },
  { id: 'research', label: '調査・プロトタイプ検証' },
  { id: 'refactor', label: '既存コード改修・改善' },
];

export const ENDPOINT_MODES = [
  { id: 'auto', label: '自動判別（推奨：AIza→AI Studio / AQ.→Vertex→AI Studioフォールバック）' },
  { id: 'ai_studio', label: 'Gemini Developer API（AI Studio: generativelanguage.googleapis.com）' },
  { id: 'vertex_express', label: 'Vertex AI Express Mode（aiplatform.googleapis.com）' },
];

export const RECOMMENDED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3-pro-preview',
  'gemini-2.0-flash',
];

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createSampleProject() {
  const now = new Date().toISOString();
  return {
    id: generateId('proj'),
    title: 'サンプル：社内ナレッジ検索ミニアプリ企画',
    context:
      'チーム内の議事録や手順書が散在しており、新メンバーの立ち上がりに時間がかかっている。まずは軽量なWebツールから試したい。',
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: generateId('msg'),
        role: 'user',
        mode: 'deepdive',
        content:
          'チームのドキュメントがGoogle DriveとSlackに散らばっていて、毎回「あの手順どこ？」と聞かれます。どう解決するのがよさそうか壁打ちしたいです。',
        createdAt: now,
      },
      {
        id: generateId('msg'),
        role: 'assistant',
        mode: 'deepdive',
        content:
          'よい課題設定です。まず根本原因を3つに切り分けてみましょう。\n\n1. **入口が分散している**：探す側が「DriveかSlackか」を毎回推測している\n2. **最新版の判定ができない**：古い手順書と最新手順書が混在している\n3. **更新の仕組みがない**：作って終わりになりやすい\n\n### 最初の一歩（MVP案）\nいきなり全文検索基盤を作るより、**「よく聞かれる質問トップ20と公式リンクを1画面で絞り込める軽量ポータル＋更新日バッジ」**から始めると効果検証が早いです。\n\n対象人数と、よく聞かれる質問のジャンルを教えていただけますか？',
        createdAt: now,
      },
    ],
    handoffs: [
      {
        id: generateId('ho'),
        title: 'ナレッジ検索ミニアプリ MVP開発依頼',
        type: 'app',
        status: 'draft',
        docChecks: ['readme', 'architecture', 'user_guide'],
        recommendedCommand: '/plan',
        githubIssueUrl: '',
        content: `# Antigravity 依頼パッケージ: ナレッジ検索ミニアプリ MVP開発

## 1. 背景・課題（Gemini壁打ちサマリー）
- チームの議事録・手順書が散在し、「あの手順どこ？」という問い合わせが頻発している。
- まずは全文検索基盤ではなく、**頻出Q&Aと公式リンクを即座に絞り込める軽量Webポータル**をMVPとして構築し、効果検証を行いたい。

## 2. 依頼内容（何をどうしたいか）
- カテゴリフィルタ＋インクリメンタル検索ができるWebアプリを作成する。
- 各記事に「最終更新日」「担当者」「公式リンク」を表示し、鮮度が分かるようにする。
- 管理画面（またはJSON編集）から簡単に項目を追加・更新できるようにする。

## 3. 同時作成してほしいドキュメント
アプリ実装とあわせて、以下のドキュメントを作成してください。
- [ ] \`README.md\`（概要・セットアップ・デプロイ方法）
- [ ] \`docs/architecture.md\`（画面構成・データ構造・拡張ポイント）
- [ ] \`docs/user-guide.md\`（メンバー向けの検索・登録ガイド）

## 4. 進め方メモ
- 必要に応じて \`/plan\` で設計計画を提示してから実装を進めてください。`,
        createdAt: now,
      },
    ],
    documents: [
      {
        id: generateId('doc'),
        type: 'requirements',
        title: '要件定義書（ドラフト）',
        filename: 'docs/requirements.md',
        content: `# 要件定義書：社内ナレッジ検索ミニアプリ

## 目的
新メンバーおよび既存メンバーが、業務手順や公式ドキュメントへ30秒以内に到達できる環境を整える。

## MVP機能要件
- キーワードによるリアルタイム絞り込み検索
- カテゴリタグ（開発環境 / 運用 / オンボーディング等）によるフィルタ
- 最終更新日と更新者の表示（90日以上未更新は注意バッジ）
- エントリの追加・編集・JSONエクスポート

## 非機能要件
- 外部DB不要で静的ホスティング（GitHub Pages等）可能
- スマートフォン・PCの両方で快適に閲覧可能`,
        updatedAt: now,
      },
    ],
    deliverables: [
      {
        id: generateId('deliv'),
        title: 'MVP要件ドラフト整理完了',
        kind: 'doc',
        url: '',
        notes: 'Geminiとの壁打ちでMVPスコープを確定。次はAntigravityへ実装依頼予定。',
        createdAt: now,
      },
    ],
  };
}

export function createEmptyProject(title = '新しいプロジェクト') {
  const now = new Date().toISOString();
  return {
    id: generateId('proj'),
    title,
    context: '',
    createdAt: now,
    updatedAt: now,
    messages: [],
    handoffs: [],
    documents: [],
    deliverables: [],
  };
}

export function getDefaultState() {
  const sample = createSampleProject();
  return {
    version: 1,
    activeProjectId: sample.id,
    settings: {
      geminiApiKey: '',
      endpointMode: 'auto', // 'auto' | 'ai_studio' | 'vertex_express'
      model: 'gemini-2.5-flash',
      githubRepo: '',
      githubToken: '',
      theme: 'light',
    },
    projects: [sample],
  };
}

export function normalizeProject(p) {
  const now = new Date().toISOString();
  return {
    id: p?.id || generateId('proj'),
    title: typeof p?.title === 'string' ? p.title : '無題プロジェクト',
    context: typeof p?.context === 'string' ? p.context : '',
    createdAt: p?.createdAt || now,
    updatedAt: p?.updatedAt || now,
    messages: Array.isArray(p?.messages) ? p.messages : [],
    handoffs: Array.isArray(p?.handoffs) ? p.handoffs : [],
    documents: Array.isArray(p?.documents) ? p.documents : [],
    deliverables: Array.isArray(p?.deliverables) ? p.deliverables : [],
  };
}

export function loadState(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return getDefaultState();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.projects) || parsed.projects.length === 0) {
      return getDefaultState();
    }
    const defaults = getDefaultState();
    const projects = parsed.projects.map(normalizeProject);
    const activeProjectId = projects.some((p) => p.id === parsed.activeProjectId)
      ? parsed.activeProjectId
      : projects[0].id;
    return {
      ...defaults,
      ...parsed,
      activeProjectId,
      projects,
      settings: {
        ...defaults.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    return getDefaultState();
  }
}

export function saveState(state, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save state:', err);
  }
}

export function createSafeBackupPayload(state) {
  return {
    version: state.version || 1,
    exportedAt: new Date().toISOString(),
    activeProjectId: state.activeProjectId,
    settings: {
      ...state.settings,
      geminiApiKey: '',
      githubToken: '',
    },
    projects: state.projects,
  };
}
