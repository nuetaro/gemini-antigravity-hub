/**
 * Main interactive controller for Gemini × Antigravity Hub.
 */

import { escapeHtml, renderMarkdown } from './markdown.js';
import {
  CHAT_MODES,
  DOC_TYPES,
  HANDOFF_TYPES,
  ENDPOINT_MODES,
  RECOMMENDED_MODELS,
  generateId,
  createEmptyProject,
  getDefaultState,
  loadState,
  saveState,
  createSafeBackupPayload,
  normalizeProject,
} from './store.js';
import {
  detectApiKeyInfo,
  testGeminiConnection,
  sendGeminiChat,
  generateHandoffPackage,
  generateProjectDocument,
  createGitHubIssue,
} from './gemini.js';

let state = loadState();

const ui = {
  activeTab: 'chat', // 'chat' | 'handoff' | 'docs'
  activeMode: 'brainstorm',
  showContextDrawer: false,
  showSettingsModal: false,
  mobileSidebarOpen: false,
  isSendingChat: false,
  isGeneratingHandoff: false,
  isGeneratingDoc: false,
  isCreatingIssue: false,
  isTestingConnection: false,

  // Settings modal transient state
  showApiKeyText: false,
  showGhTokenText: false,
  connectionDiag: null, // { ok: boolean, message: string } | null

  // Handoff form state
  handoffType: 'app',
  handoffGoal: '',
  handoffDocChecks: ['readme', 'architecture', 'user_guide'],
  selectedHandoffId: null,
  handoffPreviewMode: 'edit', // 'edit' | 'preview'

  // Docs form state
  docTypeId: 'readme',
  docExtraContext: '',
  selectedDocId: null,
  docPreviewMode: 'preview', // 'edit' | 'preview'

  // Deliverable form state
  delivTitle: '',
  delivKind: 'app',
  delivUrl: '',
  delivNotes: '',

  // Chat draft
  chatDraft: '',
};

function getActiveProject() {
  let proj = state.projects.find((p) => p.id === state.activeProjectId);
  if (!proj) {
    proj = state.projects[0];
    state.activeProjectId = proj.id;
  }
  return proj;
}

function persist() {
  saveState(state);
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

async function copyText(text, successMsg = 'クリップボードにコピーしました') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg);
  }
}

function downloadFile(filename, content, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`${filename} をダウンロードしました`);
}

function formatShortTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderSidebar(project) {
  const isConnected = Boolean(state.settings.geminiApiKey?.trim());
  const keyInfo = detectApiKeyInfo(state.settings.geminiApiKey);
  return `
    <div class="sidebar-overlay ${ui.mobileSidebarOpen ? 'open' : ''}" data-action="close-sidebar"></div>
    <aside class="sidebar ${ui.mobileSidebarOpen ? 'open' : ''}" aria-label="プロジェクト一覧">
      <div class="sidebar-brand">
        <div class="brand-mark">
          <div class="brand-logo" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="9" cy="12" r="5"></circle>
              <circle cx="15" cy="12" r="5"></circle>
            </svg>
          </div>
          <div class="brand-text">
            <h1 class="brand-title">Gemini × Antigravity</h1>
            <span class="brand-sub">Wall-bounce to Build Hub</span>
          </div>
        </div>
      </div>

      <div class="sidebar-actions">
        <button id="btn-new-project" type="button" class="btn-new-project" data-action="new-project">
          <span>＋</span> 新しいプロジェクト
        </button>
      </div>

      <div class="sidebar-section-label">プロジェクト (${state.projects.length})</div>
      <div class="project-list">
        ${state.projects
          .map((p) => {
            const active = p.id === project.id ? 'active' : '';
            return `
              <div class="project-item ${active}" data-action="select-project" data-id="${escapeHtml(p.id)}" role="button" tabindex="0">
                <div class="project-item-main">
                  <div class="project-item-title">${escapeHtml(p.title || '無題プロジェクト')}</div>
                  <div class="project-item-meta">
                    <span>会話 ${p.messages.length}</span>
                    <span>依頼 ${p.handoffs.length}</span>
                    <span>文書 ${p.documents.length}</span>
                  </div>
                </div>
                ${
                  state.projects.length > 1
                    ? `<button type="button" class="project-item-delete" title="プロジェクトを削除" aria-label="プロジェクトを削除" data-action="delete-project" data-id="${escapeHtml(
                        p.id
                      )}">✕</button>`
                    : ''
                }
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="sidebar-footer">
        <button id="btn-api-status" type="button" class="api-status-pill" data-action="open-settings">
          <span class="status-dot ${isConnected ? 'connected' : 'demo'}"></span>
          <span class="api-status-text">
            <span class="api-status-primary">${isConnected ? `Gemini接続中 (${escapeHtml(keyInfo.shortLabel)})` : 'デモモード（APIキー設定）'}</span>
            <span class="api-status-sub">${escapeHtml(state.settings.model || 'gemini-2.5-flash')}</span>
          </span>
        </button>
        <div class="sidebar-footer-row">
          <button id="btn-open-settings" type="button" class="btn btn-sm" style="flex:1" data-action="open-settings">設定</button>
          <button id="btn-toggle-theme" type="button" class="btn btn-sm" data-action="toggle-theme" title="テーマ切替">
            ${state.settings.theme === 'dark' ? '☀ ライト' : '☾ ダーク'}
          </button>
        </div>
      </div>
    </aside>
  `;
}

function renderTopbar(project) {
  return `
    <header class="topbar">
      <div class="topbar-left">
        <button id="btn-mobile-menu" type="button" class="btn-mobile-menu" data-action="toggle-sidebar" aria-label="メニューを開く">☰</button>
        <input
          id="project-title-input"
          class="project-title-input"
          type="text"
          value="${escapeHtml(project.title)}"
          aria-label="プロジェクト名"
          placeholder="プロジェクト名を入力..."
        />
      </div>

      <nav class="topbar-tabs" role="tablist" aria-label="ワークスペース切替">
        <button id="tab-chat" type="button" class="tab-btn ${ui.activeTab === 'chat' ? 'active' : ''}" data-action="switch-tab" data-tab="chat" role="tab" aria-selected="${ui.activeTab === 'chat'}">
          Gemini 壁打ち <span class="tab-badge">${project.messages.length}</span>
        </button>
        <button id="tab-handoff" type="button" class="tab-btn ${ui.activeTab === 'handoff' ? 'active' : ''}" data-action="switch-tab" data-tab="handoff" role="tab" aria-selected="${ui.activeTab === 'handoff'}">
          Antigravity 依頼 <span class="tab-badge">${project.handoffs.length}</span>
        </button>
        <button id="tab-docs" type="button" class="tab-btn ${ui.activeTab === 'docs' ? 'active' : ''}" data-action="switch-tab" data-tab="docs" role="tab" aria-selected="${ui.activeTab === 'docs'}">
          成果物・ドキュメント <span class="tab-badge">${project.documents.length + project.deliverables.length}</span>
        </button>
      </nav>

      <div class="topbar-right">
        <button id="btn-quick-handoff" type="button" class="btn btn-primary" data-action="quick-generate-handoff" ${
          ui.isGeneratingHandoff ? 'disabled' : ''
        }>
          ${ui.isGeneratingHandoff ? '<span class="spinner"></span> 生成中...' : '✦ Antigravity依頼を生成'}
        </button>
      </div>
    </header>
  `;
}

function renderChatView(project) {
  const activeModeObj = CHAT_MODES.find((m) => m.id === ui.activeMode) || CHAT_MODES[0];

  return `
    <section class="chat-layout" aria-label="Gemini壁打ちチャット">
      <div class="chat-toolbar">
        <div class="mode-selector" role="group" aria-label="思考モード">
          ${CHAT_MODES.map(
            (m) => `
              <button type="button" class="mode-chip ${ui.activeMode === m.id ? 'active' : ''}" data-action="set-mode" data-mode="${m.id}">
                ${escapeHtml(m.label)}
              </button>
            `
          ).join('')}
        </div>
        <div class="context-toggle-bar">
          <button id="btn-toggle-context" type="button" class="btn btn-sm btn-ghost" data-action="toggle-context">
            ${ui.showContextDrawer ? '▲ 前提コンテキストを閉じる' : '▼ 前提コンテキストを編集'}
          </button>
        </div>
      </div>

      ${
        ui.showContextDrawer
          ? `
        <div class="context-drawer">
          <label for="project-context-input">プロジェクトの前提・制約（Geminiの回答とAntigravity依頼に自動反映されます）</label>
          <textarea id="project-context-input" placeholder="例：対象ユーザー、予算・技術制約、ゴールなど...">${escapeHtml(
            project.context
          )}</textarea>
        </div>
      `
          : ''
      }

      <div id="chat-messages" class="chat-messages">
        <div class="chat-messages-inner">
          ${
            project.messages.length === 0
              ? `
            <div class="chat-empty">
              <h2>Geminiと壁打ちを始めましょう</h2>
              <p>課題の深掘り・アイデア出し・対策立案をここで相談し、実装やドキュメント作成が必要になったら右上の「Antigravity依頼を生成」ボタン1つで文脈ごと引き継げます。</p>
            </div>
          `
              : project.messages
                  .map((m) => {
                    const modeLabel = CHAT_MODES.find((cm) => cm.id === m.mode)?.label || '';
                    return `
                      <div class="msg-row ${m.role}">
                        <div class="msg-avatar ${m.role}" aria-hidden="true">${m.role === 'assistant' ? 'G' : 'You'}</div>
                        <div class="msg-col">
                          <div class="msg-bubble">
                            <div class="msg-meta">
                              ${modeLabel ? `<span class="msg-mode-tag">${escapeHtml(modeLabel)}</span>` : ''}
                              <span>${formatShortTime(m.createdAt)}</span>
                            </div>
                            <div class="md-content">${renderMarkdown(m.content)}</div>
                          </div>
                          ${
                            m.role === 'assistant'
                              ? `
                            <div class="msg-actions">
                              <button type="button" class="btn btn-xs btn-ghost" data-action="copy-msg" data-id="${escapeHtml(m.id)}">コピー</button>
                              <button type="button" class="btn btn-xs btn-ghost" data-action="save-msg-as-doc" data-id="${escapeHtml(m.id)}">ドキュメントに保存</button>
                            </div>
                          `
                              : ''
                          }
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
          ${
            ui.isSendingChat
              ? `
            <div class="msg-row assistant">
              <div class="msg-avatar assistant" aria-hidden="true">G</div>
              <div class="msg-col">
                <div class="msg-bubble">
                  <span class="spinner"></span> Geminiが考えています...
                </div>
              </div>
            </div>
          `
              : ''
          }
        </div>
      </div>

      <div class="chat-composer-wrap">
        <div class="chat-composer-inner">
          <div class="quick-prompts">
            ${activeModeObj.quickPrompts
              .map(
                (q) =>
                  `<button type="button" class="quick-prompt-chip" data-action="insert-prompt" data-prompt="${escapeHtml(q)}">${escapeHtml(
                    q
                  )}</button>`
              )
              .join('')}
          </div>
          <div class="composer-box">
            <textarea
              id="chat-input"
              placeholder="Geminiに相談・壁打ちする内容を入力（Enterで送信 / Shift+Enterで改行）..."
              rows="2"
            >${escapeHtml(ui.chatDraft)}</textarea>
            <button id="btn-send-chat" type="button" class="btn btn-primary" data-action="send-chat" ${ui.isSendingChat ? 'disabled' : ''}>
              送信
            </button>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderHandoffView(project) {
  const selectedHandoff =
    project.handoffs.find((h) => h.id === ui.selectedHandoffId) || project.handoffs[0] || null;
  if (selectedHandoff && ui.selectedHandoffId !== selectedHandoff.id) {
    ui.selectedHandoffId = selectedHandoff.id;
  }

  return `
    <section class="panel-scroll" aria-label="Antigravity依頼パッケージ">
      <div class="panel-container">
        <div class="two-col-grid">
          <!-- Left: Generator + History -->
          <div style="display:flex; flex-direction:column; gap:16px;">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">依頼パッケージを生成</h2>
                  <p class="card-desc">これまでのGemini会話履歴（${project.messages.length}件）を自動で要約・構造化します。</p>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="handoff-type-select">依頼種別</label>
                <select id="handoff-type-select" class="select">
                  ${HANDOFF_TYPES.map(
                    (t) =>
                      `<option value="${t.id}" ${ui.handoffType === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="handoff-goal-input">何をどうしたいか（追加指示・優先事項）</label>
                <textarea id="handoff-goal-input" class="textarea" rows="3" placeholder="例：Reactではなくゼロ依存HTMLで作ってほしい。モバイル対応も必須。">${escapeHtml(
                  ui.handoffGoal
                )}</textarea>
              </div>

              <div class="form-group">
                <span class="form-label">アプリと一緒に作成してほしいドキュメント</span>
                <div class="checkbox-grid">
                  ${DOC_TYPES.map((d) => {
                    const checked = ui.handoffDocChecks.includes(d.id) ? 'checked' : '';
                    return `
                      <label class="checkbox-item">
                        <input type="checkbox" data-action="toggle-handoff-doc" data-doc-id="${d.id}" ${checked} />
                        <span>${escapeHtml(d.label.split('（')[0])}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
              </div>

              <button id="btn-generate-handoff" type="button" class="btn btn-primary" style="width:100%" data-action="generate-handoff" ${
                ui.isGeneratingHandoff ? 'disabled' : ''
              }>
                ${ui.isGeneratingHandoff ? '<span class="spinner"></span> パッケージ生成中...' : '✦ 会話履歴から依頼パッケージを生成'}
              </button>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">依頼履歴 (${project.handoffs.length})</h3>
              </div>
              <div class="item-list">
                ${
                  project.handoffs.length === 0
                    ? `<p class="card-desc">まだ依頼パッケージがありません。上のボタンから生成してください。</p>`
                    : project.handoffs
                        .map((h) => {
                          const isSelected = selectedHandoff && h.id === selectedHandoff.id;
                          const badgeClass =
                            h.status === 'done' ? 'badge-done' : h.status === 'sent' ? 'badge-sent' : 'badge-draft';
                          const badgeText =
                            h.status === 'done' ? '完了' : h.status === 'sent' ? '依頼中' : '下書き';
                          return `
                            <div class="list-card ${isSelected ? 'selected' : ''}" data-action="select-handoff" data-id="${escapeHtml(
                            h.id
                          )}" role="button" tabindex="0">
                              <div class="list-card-top">
                                <span class="list-card-title">${escapeHtml(h.title)}</span>
                                <span class="badge ${badgeClass}">${badgeText}</span>
                              </div>
                              <div style="font-size:11.5px; color:var(--text-muted); display:flex; justify-content:space-between;">
                                <span>${escapeHtml(HANDOFF_TYPES.find((t) => t.id === h.type)?.label || h.type)}</span>
                                <span>${formatShortTime(h.createdAt)}</span>
                              </div>
                            </div>
                          `;
                        })
                        .join('')
                }
              </div>
            </div>
          </div>

          <!-- Right: Editor / Preview -->
          <div class="card">
            ${
              !selectedHandoff
                ? `<div class="chat-empty"><h2>依頼パッケージを選択または生成</h2><p>左のフォームからGeminiとの壁打ち内容をAntigravity向け依頼書へ変換できます。</p></div>`
                : `
              <div class="card-header" style="flex-wrap:wrap;">
                <div style="min-width:0; flex:1;">
                  <h2 class="card-title">${escapeHtml(selectedHandoff.title)}</h2>
                  <p class="card-desc">このままコピーしてAntigravityへ貼り付けるだけで、文脈・要件・ドキュメント作成指示が伝わります。</p>
                </div>
                <div class="action-bar">
                  <select id="handoff-status-select" class="select" style="width:auto;" aria-label="依頼ステータス" data-id="${escapeHtml(
                    selectedHandoff.id
                  )}">
                    <option value="draft" ${selectedHandoff.status === 'draft' ? 'selected' : ''}>下書き</option>
                    <option value="sent" ${selectedHandoff.status === 'sent' ? 'selected' : ''}>依頼中</option>
                    <option value="done" ${selectedHandoff.status === 'done' ? 'selected' : ''}>完了</option>
                  </select>
                  <button type="button" class="btn btn-sm" data-action="toggle-handoff-preview">
                    ${ui.handoffPreviewMode === 'edit' ? 'プレビュー表示' : '編集に戻る'}
                  </button>
                </div>
              </div>

              <div class="action-bar" style="margin-bottom:12px;">
                <button id="btn-copy-handoff" type="button" class="btn btn-primary btn-sm" data-action="copy-handoff">📋 Antigravity用にコピー</button>
                <button id="btn-download-handoff" type="button" class="btn btn-sm" data-action="download-handoff">⬇ Markdown保存</button>
                <button id="btn-create-gh-issue" type="button" class="btn btn-soft btn-sm" data-action="create-github-issue" ${
                  ui.isCreatingIssue ? 'disabled' : ''
                }>
                  ${ui.isCreatingIssue ? '<span class="spinner"></span> 起票中...' : 'GitHub Issue起票'}
                </button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="delete-handoff" data-id="${escapeHtml(
                  selectedHandoff.id
                )}">削除</button>
                ${
                  selectedHandoff.githubIssueUrl
                    ? `<a href="${escapeHtml(
                        selectedHandoff.githubIssueUrl
                      )}" target="_blank" rel="noopener noreferrer" style="font-size:12px; font-weight:600;">Issueを開く ↗</a>`
                    : ''
                }
              </div>

              ${
                ui.handoffPreviewMode === 'edit'
                  ? `<textarea id="handoff-content-editor" class="textarea textarea-code" data-id="${escapeHtml(
                      selectedHandoff.id
                    )}">${escapeHtml(selectedHandoff.content)}</textarea>`
                  : `<div class="md-content" style="padding:12px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-canvas);">${renderMarkdown(
                      selectedHandoff.content
                    )}</div>`
              }
            `
            }
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderDocsView(project) {
  const selectedDoc = project.documents.find((d) => d.id === ui.selectedDocId) || project.documents[0] || null;
  if (selectedDoc && ui.selectedDocId !== selectedDoc.id) {
    ui.selectedDocId = selectedDoc.id;
  }

  return `
    <section class="panel-scroll" aria-label="成果物・ドキュメント管理">
      <div class="panel-container">
        <div class="two-col-grid">
          <!-- Left: Doc Generator & Doc List -->
          <div style="display:flex; flex-direction:column; gap:16px;">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">ドキュメント自動生成</h2>
                  <p class="card-desc">アプリ作成後や要件整理時に必要なドキュメントを自動生成します。</p>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="doc-type-select">ドキュメント種別</label>
                <select id="doc-type-select" class="select">
                  ${DOC_TYPES.map(
                    (d) =>
                      `<option value="${d.id}" ${ui.docTypeId === d.id ? 'selected' : ''}>${escapeHtml(d.label)}</option>`
                  ).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="doc-extra-context">作成したアプリの概要・ファイル構成（任意）</label>
                <textarea id="doc-extra-context" class="textarea" rows="3" placeholder="例：Antigravityで作成した機能一覧、URL、ディレクトリ構成など...">${escapeHtml(
                  ui.docExtraContext
                )}</textarea>
              </div>

              <button id="btn-generate-doc" type="button" class="btn btn-primary" style="width:100%" data-action="generate-doc" ${
                ui.isGeneratingDoc ? 'disabled' : ''
              }>
                ${ui.isGeneratingDoc ? '<span class="spinner"></span> 生成中...' : '✦ ドキュメントを生成'}
              </button>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">ドキュメント一覧 (${project.documents.length})</h3>
                <div class="action-bar">
                  <button type="button" class="btn btn-xs" data-action="new-blank-doc">＋ 新規</button>
                  <label class="btn btn-xs" style="margin:0;">
                    .md読込
                    <input id="import-md-input" type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" style="display:none;" />
                  </label>
                </div>
              </div>
              <div class="item-list">
                ${
                  project.documents.length === 0
                    ? `<p class="card-desc">ドキュメントはまだありません。</p>`
                    : project.documents
                        .map((doc) => {
                          const isSelected = selectedDoc && doc.id === selectedDoc.id;
                          return `
                            <div class="list-card ${isSelected ? 'selected' : ''}" data-action="select-doc" data-id="${escapeHtml(
                            doc.id
                          )}" role="button" tabindex="0">
                              <div class="list-card-top">
                                <span class="list-card-title">${escapeHtml(doc.title)}</span>
                                <span class="badge badge-draft">${escapeHtml(doc.filename)}</span>
                              </div>
                            </div>
                          `;
                        })
                        .join('')
                }
              </div>
            </div>
          </div>

          <!-- Right: Doc Viewer/Editor + Deliverables Registry -->
          <div style="display:flex; flex-direction:column; gap:16px;">
            <div class="card">
              ${
                !selectedDoc
                  ? `<div class="chat-empty"><h2>ドキュメントを選択または生成</h2><p>README・要件定義書・設計書・利用ガイドなどを一元管理できます。</p></div>`
                  : `
                <div class="card-header" style="flex-wrap:wrap;">
                  <div>
                    <h2 class="card-title">${escapeHtml(selectedDoc.title)}</h2>
                    <p class="card-desc">想定パス: <code>${escapeHtml(selectedDoc.filename)}</code></p>
                  </div>
                  <div class="action-bar">
                    <button type="button" class="btn btn-sm" data-action="toggle-doc-preview">
                      ${ui.docPreviewMode === 'preview' ? '編集する' : 'プレビュー'}
                    </button>
                    <button type="button" class="btn btn-sm" data-action="copy-doc">コピー</button>
                    <button type="button" class="btn btn-sm btn-soft" data-action="download-doc">⬇ .md保存</button>
                    <button type="button" class="btn btn-sm btn-ghost" data-action="delete-doc" data-id="${escapeHtml(
                      selectedDoc.id
                    )}">削除</button>
                  </div>
                </div>
                ${
                  ui.docPreviewMode === 'edit'
                    ? `<textarea id="doc-content-editor" class="textarea textarea-code" data-id="${escapeHtml(
                        selectedDoc.id
                      )}">${escapeHtml(selectedDoc.content)}</textarea>`
                    : `<div class="md-content" style="padding:14px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-canvas);">${renderMarkdown(
                        selectedDoc.content
                      )}</div>`
                }
              `
              }
            </div>

            <!-- Deliverables Registry -->
            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">成果物レジストリ (${project.deliverables.length})</h3>
                  <p class="card-desc">Antigravityで作ったアプリURL・PR・メモを記録し、そのままGeminiのレビュー壁打ちへ引用できます。</p>
                </div>
              </div>

              <div style="display:grid; grid-template-columns: 1fr 140px; gap:8px; margin-bottom:8px;">
                <input id="deliv-title" class="input" type="text" placeholder="成果物名（例：MVPプロトタイプ v1）" value="${escapeHtml(
                  ui.delivTitle
                )}" />
                <select id="deliv-kind" class="select" aria-label="成果物種別">
                  <option value="app" ${ui.delivKind === 'app' ? 'selected' : ''}>アプリ</option>
                  <option value="repo" ${ui.delivKind === 'repo' ? 'selected' : ''}>PR / Repo</option>
                  <option value="doc" ${ui.delivKind === 'doc' ? 'selected' : ''}>ドキュメント</option>
                  <option value="other" ${ui.delivKind === 'other' ? 'selected' : ''}>その他</option>
                </select>
              </div>
              <div style="display:grid; grid-template-columns: 1fr 1fr auto; gap:8px; margin-bottom:14px;">
                <input id="deliv-url" class="input" type="url" placeholder="URL / パス（任意）" value="${escapeHtml(
                  ui.delivUrl
                )}" />
                <input id="deliv-notes" class="input" type="text" placeholder="メモ・検証結果（任意）" value="${escapeHtml(
                  ui.delivNotes
                )}" />
                <button id="btn-add-deliverable" type="button" class="btn btn-primary btn-sm" data-action="add-deliverable">追加</button>
              </div>

              <div class="item-list">
                ${
                  project.deliverables.length === 0
                    ? `<p class="card-desc">まだ成果物が登録されていません。</p>`
                    : project.deliverables
                        .map(
                          (item) => `
                        <div class="list-card">
                          <div class="list-card-top">
                            <span class="list-card-title">${escapeHtml(item.title)}</span>
                            <div class="action-bar">
                              <button type="button" class="btn btn-sm btn-soft" data-action="quote-deliverable" data-id="${escapeHtml(
                                item.id
                              )}">Geminiでレビュー</button>
                              <button type="button" class="btn btn-sm btn-ghost" aria-label="成果物を削除" data-action="delete-deliverable" data-id="${escapeHtml(
                                item.id
                              )}">✕</button>
                            </div>
                          </div>
                          ${
                            item.url
                              ? `<div style="font-size:12px;"><a href="${escapeHtml(
                                  item.url
                                )}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.url)}</a></div>`
                              : ''
                          }
                          ${item.notes ? `<div style="font-size:12.5px; color:var(--text-secondary);">${escapeHtml(item.notes)}</div>` : ''}
                        </div>
                      `
                        )
                        .join('')
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderSettingsModal() {
  if (!ui.showSettingsModal) return '';
  const keyInfo = detectApiKeyInfo(state.settings.geminiApiKey);
  const keyBadgeClass =
    keyInfo.kind === 'aq' ? 'badge-teal' : keyInfo.kind === 'aiza' ? 'badge-info' : 'badge-draft';

  return `
    <div class="modal-backdrop" data-action="close-settings-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="modal-header">
          <h2 id="settings-title" class="modal-title">連携・ツール設定</h2>
          <button type="button" class="btn btn-sm btn-ghost" aria-label="閉じる" data-action="close-settings">✕</button>
        </div>

        <div class="form-group">
          <label class="form-label" for="setting-api-key">
            <span>Gemini / Vertex AI APIキー（AIza... / AQ. 両対応）</span>
            <span id="setting-key-badge" class="badge ${keyBadgeClass}">${escapeHtml(keyInfo.shortLabel)}</span>
          </label>
          <div class="input-row">
            <input id="setting-api-key" class="input" type="${ui.showApiKeyText ? 'text' : 'password'}" placeholder="AIza... または AQ...." value="${escapeHtml(
              state.settings.geminiApiKey
            )}" autocomplete="off" />
            <button type="button" class="btn btn-sm" data-action="toggle-apikey-visibility">
              ${ui.showApiKeyText ? '隠す' : '表示'}
            </button>
          </div>
          <span id="setting-key-hint" class="card-desc">${escapeHtml(keyInfo.detailLabel)}。キーはこのブラウザのLocalStorageにのみ保存され、JSONバックアップには含まれません。</span>
        </div>

        <div class="form-group">
          <label class="form-label" for="setting-endpoint-mode">接続エンドポイント方式</label>
          <select id="setting-endpoint-mode" class="select">
            ${ENDPOINT_MODES.map(
              (m) =>
                `<option value="${m.id}" ${(state.settings.endpointMode || 'auto') === m.id ? 'selected' : ''}>${escapeHtml(
                  m.label
                )}</option>`
            ).join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="setting-model">使用モデル</label>
          <input id="setting-model" class="input" type="text" list="gemini-models" value="${escapeHtml(
            state.settings.model
          )}" />
          <datalist id="gemini-models">
            ${RECOMMENDED_MODELS.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('')}
          </datalist>
        </div>

        <div class="action-bar" style="margin-bottom:12px;">
          <button id="btn-test-gemini" type="button" class="btn btn-soft btn-sm" data-action="test-gemini" ${
            ui.isTestingConnection ? 'disabled' : ''
          }>
            ${ui.isTestingConnection ? '<span class="spinner"></span> 接続テスト中...' : '接続テスト'}
          </button>
        </div>

        ${
          ui.connectionDiag
            ? `<div class="diag-box ${ui.connectionDiag.ok ? 'success' : 'error'}">${escapeHtml(ui.connectionDiag.message)}</div>`
            : ''
        }

        <hr style="border:none; border-top:1px solid var(--border-subtle); margin:16px 0;" />

        <div class="form-group">
          <label class="form-label" for="setting-gh-repo">GitHub連携リポジトリ（任意・Issue起票用）</label>
          <input id="setting-gh-repo" class="input" type="text" placeholder="owner/repo" value="${escapeHtml(
            state.settings.githubRepo
          )}" />
        </div>

        <div class="form-group">
          <label class="form-label" for="setting-gh-token">GitHub Personal Access Token（任意）</label>
          <div class="input-row">
            <input id="setting-gh-token" class="input" type="${ui.showGhTokenText ? 'text' : 'password'}" placeholder="ghp_... または github_pat_..." value="${escapeHtml(
              state.settings.githubToken
            )}" autocomplete="off" />
            <button type="button" class="btn btn-sm" data-action="toggle-ghtoken-visibility">
              ${ui.showGhTokenText ? '隠す' : '表示'}
            </button>
          </div>
        </div>

        <hr style="border:none; border-top:1px solid var(--border-subtle); margin:16px 0;" />

        <div class="form-group">
          <span class="form-label">データ管理（バックアップ・他端末移行）</span>
          <div class="action-bar">
            <button id="btn-export-json" type="button" class="btn btn-sm" data-action="export-json">JSONエクスポート</button>
            <label class="btn btn-sm" style="margin:0;">
              JSONインポート
              <input id="import-json-input" type="file" accept="application/json" style="display:none;" />
            </label>
            <button id="btn-reset-data" type="button" class="btn btn-sm btn-ghost" style="color:var(--status-danger);" data-action="reset-data">初期データに戻す</button>
          </div>
        </div>

        <div class="action-bar" style="justify-content:flex-end; margin-top:18px;">
          <button type="button" class="btn" data-action="close-settings">キャンセル</button>
          <button id="btn-save-settings" type="button" class="btn btn-primary" data-action="save-settings">設定を保存</button>
        </div>
      </div>
    </div>
  `;
}

function render() {
  applyTheme();
  const project = getActiveProject();
  const root = document.getElementById('app');
  if (!root) return;

  let mainContent = '';
  if (ui.activeTab === 'chat') mainContent = renderChatView(project);
  else if (ui.activeTab === 'handoff') mainContent = renderHandoffView(project);
  else mainContent = renderDocsView(project);

  root.innerHTML = `
    <div class="app-shell">
      ${renderSidebar(project)}
      <main class="main-area">
        ${renderTopbar(project)}
        <div class="workspace-body">${mainContent}</div>
      </main>
    </div>
    ${renderSettingsModal()}
    <div id="toast-container" class="toast-container" aria-live="polite"></div>
  `;

  if (ui.activeTab === 'chat') {
    const scroller = document.getElementById('chat-messages');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }
}

async function handleSendChat() {
  const input = document.getElementById('chat-input');
  const text = (input ? input.value : ui.chatDraft).trim();
  if (!text || ui.isSendingChat) return;

  const project = getActiveProject();
  const now = new Date().toISOString();
  project.messages.push({
    id: generateId('msg'),
    role: 'user',
    mode: ui.activeMode,
    content: text,
    createdAt: now,
  });
  project.updatedAt = now;
  ui.chatDraft = '';
  ui.isSendingChat = true;
  persist();
  render();

  try {
    const reply = await sendGeminiChat({
      project: { ...project, messages: project.messages.slice(0, -1) },
      modeId: ui.activeMode,
      userText: text,
      settings: state.settings,
    });
    project.messages.push({
      id: generateId('msg'),
      role: 'assistant',
      mode: ui.activeMode,
      content: reply,
      createdAt: new Date().toISOString(),
    });
    project.updatedAt = new Date().toISOString();
  } catch (err) {
    project.messages.push({
      id: generateId('msg'),
      role: 'assistant',
      mode: ui.activeMode,
      content: `⚠️ **エラー**: ${err.message}`,
      createdAt: new Date().toISOString(),
    });
  } finally {
    ui.isSendingChat = false;
    persist();
    render();
  }
}

async function handleGenerateHandoff(switchToTab = true) {
  if (ui.isGeneratingHandoff) return;
  const project = getActiveProject();
  ui.isGeneratingHandoff = true;
  if (switchToTab) ui.activeTab = 'handoff';
  render();

  try {
    const content = await generateHandoffPackage({
      project,
      handoffType: ui.handoffType,
      goalNote: ui.handoffGoal,
      docChecks: ui.handoffDocChecks,
      settings: state.settings,
    });
    const typeLabel = HANDOFF_TYPES.find((t) => t.id === ui.handoffType)?.label || '依頼';
    const newHandoff = {
      id: generateId('ho'),
      title: `${project.title}（${typeLabel}）`,
      type: ui.handoffType,
      status: 'draft',
      docChecks: [...ui.handoffDocChecks],
      githubIssueUrl: '',
      content,
      createdAt: new Date().toISOString(),
    };
    project.handoffs.unshift(newHandoff);
    project.updatedAt = new Date().toISOString();
    ui.selectedHandoffId = newHandoff.id;
    ui.handoffPreviewMode = 'edit';
    persist();
    showToast('Antigravity依頼パッケージを生成しました');
  } catch (err) {
    showToast(err.message);
  } finally {
    ui.isGeneratingHandoff = false;
    render();
  }
}

async function handleGenerateDoc() {
  if (ui.isGeneratingDoc) return;
  const project = getActiveProject();
  ui.isGeneratingDoc = true;
  render();

  try {
    const docType = DOC_TYPES.find((d) => d.id === ui.docTypeId) || DOC_TYPES[0];
    const content = await generateProjectDocument({
      project,
      docTypeId: ui.docTypeId,
      extraContext: ui.docExtraContext,
      settings: state.settings,
    });
    const newDoc = {
      id: generateId('doc'),
      type: docType.id,
      title: docType.label.split('（')[0],
      filename: docType.filename,
      content,
      updatedAt: new Date().toISOString(),
    };
    project.documents.unshift(newDoc);
    project.updatedAt = new Date().toISOString();
    ui.selectedDocId = newDoc.id;
    ui.docPreviewMode = 'preview';
    persist();
    showToast(`${docType.filename} を生成しました`);
  } catch (err) {
    showToast(err.message);
  } finally {
    ui.isGeneratingDoc = false;
    render();
  }
}

function captureSettingsDraftFromDom() {
  const apiKeyEl = document.getElementById('setting-api-key');
  const endpointEl = document.getElementById('setting-endpoint-mode');
  const modelEl = document.getElementById('setting-model');
  const ghRepoEl = document.getElementById('setting-gh-repo');
  const ghTokenEl = document.getElementById('setting-gh-token');
  if (apiKeyEl) state.settings.geminiApiKey = apiKeyEl.value.trim();
  if (endpointEl) state.settings.endpointMode = endpointEl.value;
  if (modelEl) state.settings.model = modelEl.value.trim() || 'gemini-2.5-flash';
  if (ghRepoEl) state.settings.githubRepo = ghRepoEl.value.trim();
  if (ghTokenEl) state.settings.githubToken = ghTokenEl.value.trim();
}

function bindEvents() {
  const root = document.getElementById('app');
  if (!root) return;

  root.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const project = getActiveProject();

    switch (action) {
      case 'toggle-sidebar':
        ui.mobileSidebarOpen = !ui.mobileSidebarOpen;
        render();
        break;
      case 'close-sidebar':
        ui.mobileSidebarOpen = false;
        render();
        break;
      case 'new-project': {
        const p = createEmptyProject(`新規プロジェクト ${state.projects.length + 1}`);
        state.projects.unshift(p);
        state.activeProjectId = p.id;
        ui.activeTab = 'chat';
        ui.selectedHandoffId = null;
        ui.selectedDocId = null;
        ui.mobileSidebarOpen = false;
        persist();
        render();
        showToast('新しいプロジェクトを作成しました');
        break;
      }
      case 'select-project': {
        if (e.target.closest('[data-action="delete-project"]')) return;
        state.activeProjectId = target.dataset.id;
        ui.selectedHandoffId = null;
        ui.selectedDocId = null;
        ui.mobileSidebarOpen = false;
        persist();
        render();
        break;
      }
      case 'delete-project': {
        e.stopPropagation();
        if (state.projects.length <= 1) return;
        const delId = target.dataset.id;
        state.projects = state.projects.filter((p) => p.id !== delId);
        if (state.activeProjectId === delId) {
          state.activeProjectId = state.projects[0].id;
        }
        persist();
        render();
        showToast('プロジェクトを削除しました');
        break;
      }
      case 'switch-tab':
        ui.activeTab = target.dataset.tab;
        render();
        break;
      case 'set-mode':
        ui.activeMode = target.dataset.mode;
        render();
        break;
      case 'toggle-context':
        ui.showContextDrawer = !ui.showContextDrawer;
        render();
        break;
      case 'insert-prompt':
        ui.chatDraft = target.dataset.prompt || '';
        render();
        document.getElementById('chat-input')?.focus();
        break;
      case 'send-chat':
        await handleSendChat();
        break;
      case 'copy-code': {
        const wrap = target.closest('.code-block-wrap');
        const codeText = wrap?.querySelector('pre code')?.textContent || '';
        if (codeText) await copyText(codeText, 'コードをコピーしました');
        break;
      }
      case 'copy-msg': {
        const m = project.messages.find((x) => x.id === target.dataset.id);
        if (m) await copyText(m.content, '回答をコピーしました');
        break;
      }
      case 'save-msg-as-doc': {
        const m = project.messages.find((x) => x.id === target.dataset.id);
        if (!m) break;
        const modeLabel = CHAT_MODES.find((cm) => cm.id === m.mode)?.label || '壁打ちメモ';
        const doc = {
          id: generateId('doc'),
          type: 'memo',
          title: `${modeLabel}メモ (${formatShortTime(m.createdAt)})`,
          filename: `docs/memo-${new Date().toISOString().slice(0, 10)}.md`,
          content: m.content,
          updatedAt: new Date().toISOString(),
        };
        project.documents.unshift(doc);
        ui.selectedDocId = doc.id;
        persist();
        render();
        showToast('回答をドキュメント一覧に保存しました');
        break;
      }
      case 'quick-generate-handoff':
        await handleGenerateHandoff(true);
        break;
      case 'generate-handoff':
        await handleGenerateHandoff(false);
        break;
      case 'toggle-handoff-doc': {
        const docId = target.dataset.docId;
        if (ui.handoffDocChecks.includes(docId)) {
          ui.handoffDocChecks = ui.handoffDocChecks.filter((d) => d !== docId);
        } else {
          ui.handoffDocChecks = [...ui.handoffDocChecks, docId];
        }
        break;
      }
      case 'select-handoff':
        ui.selectedHandoffId = target.dataset.id;
        render();
        break;
      case 'toggle-handoff-preview':
        ui.handoffPreviewMode = ui.handoffPreviewMode === 'edit' ? 'preview' : 'edit';
        render();
        break;
      case 'copy-handoff': {
        const h = project.handoffs.find((x) => x.id === ui.selectedHandoffId);
        if (h) {
          await copyText(h.content, 'Antigravity依頼パッケージをコピーしました');
          if (h.status === 'draft') {
            h.status = 'sent';
            persist();
            render();
          }
        }
        break;
      }
      case 'download-handoff': {
        const h = project.handoffs.find((x) => x.id === ui.selectedHandoffId);
        if (h) downloadFile(`handoff-${h.id}.md`, h.content);
        break;
      }
      case 'delete-handoff': {
        const id = target.dataset.id;
        project.handoffs = project.handoffs.filter((h) => h.id !== id);
        ui.selectedHandoffId = project.handoffs[0]?.id || null;
        persist();
        render();
        showToast('依頼パッケージを削除しました');
        break;
      }
      case 'create-github-issue': {
        const h = project.handoffs.find((x) => x.id === ui.selectedHandoffId);
        if (!h || ui.isCreatingIssue) break;
        ui.isCreatingIssue = true;
        render();
        try {
          const res = await createGitHubIssue({
            repo: state.settings.githubRepo,
            token: state.settings.githubToken,
            title: h.title,
            body: h.content,
          });
          h.githubIssueUrl = res.url;
          h.status = 'sent';
          persist();
          showToast(`GitHub Issue #${res.number} を作成しました`);
        } catch (err) {
          showToast(err.message);
        } finally {
          ui.isCreatingIssue = false;
          render();
        }
        break;
      }
      case 'generate-doc':
        await handleGenerateDoc();
        break;
      case 'new-blank-doc': {
        const now = new Date().toISOString();
        const doc = {
          id: generateId('doc'),
          type: 'custom',
          title: `新規メモ ${project.documents.length + 1}`,
          filename: `docs/note-${now.slice(0, 10)}.md`,
          content: `# 新規ドキュメント\n\nここにMarkdownで記述してください。\n`,
          updatedAt: now,
        };
        project.documents.unshift(doc);
        ui.selectedDocId = doc.id;
        ui.docPreviewMode = 'edit';
        persist();
        render();
        showToast('新規ドキュメントを作成しました');
        break;
      }
      case 'select-doc':
        ui.selectedDocId = target.dataset.id;
        render();
        break;
      case 'toggle-doc-preview':
        ui.docPreviewMode = ui.docPreviewMode === 'preview' ? 'edit' : 'preview';
        render();
        break;
      case 'copy-doc': {
        const d = project.documents.find((x) => x.id === ui.selectedDocId);
        if (d) await copyText(d.content, `${d.filename} をコピーしました`);
        break;
      }
      case 'download-doc': {
        const d = project.documents.find((x) => x.id === ui.selectedDocId);
        if (d) downloadFile(d.filename.split('/').pop() || 'document.md', d.content);
        break;
      }
      case 'delete-doc': {
        const id = target.dataset.id;
        project.documents = project.documents.filter((d) => d.id !== id);
        ui.selectedDocId = project.documents[0]?.id || null;
        persist();
        render();
        showToast('ドキュメントを削除しました');
        break;
      }
      case 'add-deliverable': {
        const title = ui.delivTitle.trim();
        if (!title) {
          showToast('成果物名を入力してください');
          break;
        }
        project.deliverables.unshift({
          id: generateId('deliv'),
          title,
          kind: ui.delivKind,
          url: ui.delivUrl.trim(),
          notes: ui.delivNotes.trim(),
          createdAt: new Date().toISOString(),
        });
        ui.delivTitle = '';
        ui.delivUrl = '';
        ui.delivNotes = '';
        persist();
        render();
        showToast('成果物を登録しました');
        break;
      }
      case 'delete-deliverable': {
        const id = target.dataset.id;
        project.deliverables = project.deliverables.filter((x) => x.id !== id);
        persist();
        render();
        break;
      }
      case 'quote-deliverable': {
        const item = project.deliverables.find((x) => x.id === target.dataset.id);
        if (!item) break;
        ui.activeTab = 'chat';
        ui.activeMode = 'review';
        ui.chatDraft = `以下の成果物についてレビューと次の改善案を壁打ちしたいです。\n- 成果物: ${item.title}${
          item.url ? `\n- URL: ${item.url}` : ''
        }${item.notes ? `\n- メモ: ${item.notes}` : ''}`;
        render();
        document.getElementById('chat-input')?.focus();
        break;
      }
      case 'toggle-theme':
        state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
        persist();
        render();
        break;
      case 'open-settings':
        ui.showSettingsModal = true;
        ui.connectionDiag = null;
        render();
        break;
      case 'close-settings':
        ui.showSettingsModal = false;
        ui.connectionDiag = null;
        render();
        break;
      case 'close-settings-backdrop':
        if (e.target === target) {
          ui.showSettingsModal = false;
          ui.connectionDiag = null;
          render();
        }
        break;
      case 'toggle-apikey-visibility':
        captureSettingsDraftFromDom();
        ui.showApiKeyText = !ui.showApiKeyText;
        render();
        break;
      case 'toggle-ghtoken-visibility':
        captureSettingsDraftFromDom();
        ui.showGhTokenText = !ui.showGhTokenText;
        render();
        break;
      case 'save-settings': {
        captureSettingsDraftFromDom();
        ui.showSettingsModal = false;
        ui.connectionDiag = null;
        persist();
        render();
        showToast('設定を保存しました');
        break;
      }
      case 'test-gemini': {
        if (ui.isTestingConnection) break;
        captureSettingsDraftFromDom();
        ui.isTestingConnection = true;
        ui.connectionDiag = null;
        render();
        try {
          const res = await testGeminiConnection({
            apiKey: state.settings.geminiApiKey,
            model: state.settings.model,
            endpointMode: state.settings.endpointMode || 'auto',
          });
          ui.connectionDiag = {
            ok: true,
            message: `接続成功（${res.latencyMs}ms）— ${res.endpointLabel} / 応答: ${res.reply.slice(0, 60)}`,
          };
          showToast('Gemini API 接続成功');
        } catch (err) {
          ui.connectionDiag = {
            ok: false,
            message: err.message,
          };
          showToast('接続テストに失敗しました');
        } finally {
          ui.isTestingConnection = false;
          render();
        }
        break;
      }
      case 'export-json': {
        const safeExport = createSafeBackupPayload(state);
        downloadFile(
          `gemini-antigravity-hub-backup-${new Date().toISOString().slice(0, 10)}.json`,
          JSON.stringify(safeExport, null, 2),
          'application/json'
        );
        break;
      }
      case 'reset-data': {
        state = getDefaultState();
        ui.showSettingsModal = false;
        ui.connectionDiag = null;
        ui.selectedHandoffId = null;
        ui.selectedDocId = null;
        persist();
        render();
        showToast('初期データにリセットしました');
        break;
      }
    }
  });

  root.addEventListener('input', (e) => {
    const project = getActiveProject();
    const id = e.target.id;
    if (id === 'project-title-input') {
      project.title = e.target.value;
      persist();
      const activeTitle = document.querySelector('.project-item.active .project-item-title');
      if (activeTitle) activeTitle.textContent = project.title || '無題プロジェクト';
    } else if (id === 'project-context-input') {
      project.context = e.target.value;
      persist();
    } else if (id === 'chat-input') {
      ui.chatDraft = e.target.value;
    } else if (id === 'handoff-goal-input') {
      ui.handoffGoal = e.target.value;
    } else if (id === 'handoff-content-editor') {
      const h = project.handoffs.find((x) => x.id === e.target.dataset.id);
      if (h) {
        h.content = e.target.value;
        persist();
      }
    } else if (id === 'doc-extra-context') {
      ui.docExtraContext = e.target.value;
    } else if (id === 'doc-content-editor') {
      const d = project.documents.find((x) => x.id === e.target.dataset.id);
      if (d) {
        d.content = e.target.value;
        d.updatedAt = new Date().toISOString();
        persist();
      }
    } else if (id === 'deliv-title') {
      ui.delivTitle = e.target.value;
    } else if (id === 'deliv-url') {
      ui.delivUrl = e.target.value;
    } else if (id === 'deliv-notes') {
      ui.delivNotes = e.target.value;
    } else if (id === 'setting-api-key') {
      const info = detectApiKeyInfo(e.target.value);
      const badge = document.getElementById('setting-key-badge');
      const hint = document.getElementById('setting-key-hint');
      if (badge) {
        badge.textContent = info.shortLabel;
        badge.className = `badge ${
          info.kind === 'aq' ? 'badge-teal' : info.kind === 'aiza' ? 'badge-info' : 'badge-draft'
        }`;
      }
      if (hint) {
        hint.textContent = `${info.detailLabel}。キーはこのブラウザのLocalStorageにのみ保存され、JSONバックアップには含まれません。`;
      }
    }
  });

  root.addEventListener('change', (e) => {
    const project = getActiveProject();
    const id = e.target.id;
    if (id === 'handoff-type-select') {
      ui.handoffType = e.target.value;
    } else if (id === 'handoff-status-select') {
      const h = project.handoffs.find((x) => x.id === e.target.dataset.id);
      if (h) {
        h.status = e.target.value;
        persist();
        render();
      }
    } else if (id === 'doc-type-select') {
      ui.docTypeId = e.target.value;
    } else if (id === 'deliv-kind') {
      ui.delivKind = e.target.value;
    } else if (id === 'import-md-input') {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || '');
        const doc = {
          id: generateId('doc'),
          type: 'imported',
          title: file.name.replace(/\.(md|markdown|txt)$/i, ''),
          filename: file.name,
          content,
          updatedAt: new Date().toISOString(),
        };
        project.documents.unshift(doc);
        ui.selectedDocId = doc.id;
        ui.docPreviewMode = 'preview';
        persist();
        render();
        showToast(`${file.name} を読み込みました`);
      };
      reader.readAsText(file);
    } else if (id === 'import-json-input') {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!Array.isArray(parsed.projects) || parsed.projects.length === 0) {
            throw new Error('不正なバックアップ形式です');
          }
          const normalized = parsed.projects.map(normalizeProject);
          state = {
            ...state,
            projects: normalized,
            activeProjectId: normalized.some((p) => p.id === parsed.activeProjectId)
              ? parsed.activeProjectId
              : normalized[0].id,
          };
          ui.showSettingsModal = false;
          ui.selectedHandoffId = null;
          ui.selectedDocId = null;
          persist();
          render();
          showToast('バックアップを復元しました');
        } catch (err) {
          showToast(`インポート失敗: ${err.message}`);
        }
      };
      reader.readAsText(file);
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSendChat();
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-action]')) {
      e.preventDefault();
      e.target.click();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.showSettingsModal) {
      ui.showSettingsModal = false;
      ui.connectionDiag = null;
      render();
    }
  });
}

export function initApp() {
  bindEvents();
  render();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
