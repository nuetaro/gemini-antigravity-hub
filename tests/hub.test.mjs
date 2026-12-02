import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, renderMarkdown } from '../js/markdown.js';
import {
  STORAGE_KEY,
  createSampleProject,
  getDefaultState,
  loadState,
  saveState,
  createSafeBackupPayload,
} from '../js/store.js';
import {
  detectApiKeyInfo,
  resolveEndpointPlan,
  resolveGeminiEndpoint,
  callGeminiAPI,
  testGeminiConnection,
  buildDemoChatReply,
  buildLocalHandoffMarkdown,
  buildLocalDocumentMarkdown,
  createGitHubIssue,
} from '../js/gemini.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('markdown: escapes XSS payloads and rejects javascript: links', () => {
  const md = '<script>alert(1)</script> [click](javascript:alert(1)) [safe](https://example.com)';
  const html = renderMarkdown(md);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">safe</a>'));
});

test('markdown: renders headings, tables, task lists, and code blocks with copy button', () => {
  const md = [
    '# タイトル',
    '',
    '| A | B |',
    '| :--- | :--- |',
    '| 1 | **bold** |',
    '',
    '- [x] 完了タスク',
    '- [ ] 未完了タスク',
    '',
    '```js',
    'const x = 1 < 2;',
    '```',
  ].join('\n');

  const html = renderMarkdown(md);
  assert.ok(html.includes('<h1>タイトル</h1>'));
  assert.ok(html.includes('<table><thead><tr><th>A</th><th>B</th></tr></thead>'));
  assert.ok(html.includes('<td><strong>bold</strong></td>'));
  assert.ok(html.includes('checked'));
  assert.ok(html.includes('data-action="copy-code"'));
  assert.ok(html.includes('const x = 1 &lt; 2;'));
});

test('store: persists and reloads state, and strips secrets on backup export', () => {
  const storage = createMemoryStorage();
  const state = getDefaultState();
  state.settings.geminiApiKey = 'AQ.secret_test_key';
  state.settings.githubToken = 'ghp_secret_token';
  state.projects[0].title = '検証プロジェクト';

  saveState(state, storage);
  assert.ok(storage.getItem(STORAGE_KEY));

  const loaded = loadState(storage);
  assert.equal(loaded.projects[0].title, '検証プロジェクト');
  assert.equal(loaded.settings.geminiApiKey, 'AQ.secret_test_key');

  const backup = createSafeBackupPayload(loaded);
  assert.equal(backup.settings.geminiApiKey, '');
  assert.equal(backup.settings.githubToken, '');
  assert.equal(backup.projects[0].title, '検証プロジェクト');
});

test('gemini: detects AIza... and AQ. API key formats accurately', () => {
  assert.equal(detectApiKeyInfo('').kind, 'none');
  assert.equal(detectApiKeyInfo('AIzaSyExampleKey123').kind, 'aiza');
  assert.equal(detectApiKeyInfo('AQ.Ab8RN6ExampleKey').kind, 'aq');
  assert.equal(detectApiKeyInfo('other_key').kind, 'custom');
});

test('gemini: builds proper endpoint routing plans for AIza... and AQ. keys', () => {
  const aizaPlan = resolveEndpointPlan('AIzaSyTest', 'gemini-2.5-flash', 'auto');
  assert.equal(aizaPlan.length, 1);
  assert.equal(aizaPlan[0].id, 'ai_studio');
  assert.ok(aizaPlan[0].url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key='));

  const aqAutoPlan = resolveEndpointPlan('AQ.TestKey', 'gemini-2.5-flash', 'auto');
  assert.equal(aqAutoPlan.length, 2);
  assert.equal(aqAutoPlan[0].id, 'vertex_express');
  assert.equal(aqAutoPlan[1].id, 'ai_studio');
  assert.ok(resolveGeminiEndpoint('AQ.TestKey', 'gemini-2.5-flash').startsWith('https://aiplatform.googleapis.com/v1/publishers/google/models/'));

  const aqForcedStudio = resolveEndpointPlan('AQ.TestKey', 'gemini-2.5-pro', 'ai_studio');
  assert.equal(aqForcedStudio.length, 1);
  assert.equal(aqForcedStudio[0].id, 'ai_studio');
});

test('gemini: AQ. key automatically falls back from Vertex AI Express to AI Studio on 403', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.includes('aiplatform.googleapis.com')) {
      return {
        ok: false,
        status: 403,
        json: async () => ({ error: { message: 'API_KEY_SERVICE_BLOCKED' } }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'OK from AI Studio' }] } }],
      }),
    };
  };

  const res = await testGeminiConnection({
    apiKey: 'AQ.StudioBoundKey',
    model: 'gemini-2.5-flash',
    endpointMode: 'auto',
    fetchImpl: mockFetch,
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.includes('aiplatform.googleapis.com'));
  assert.ok(calls[1].url.includes('generativelanguage.googleapis.com'));
  assert.equal(calls[0].body.contents[0].role, 'user');
  assert.equal(res.endpointId, 'ai_studio');
  assert.equal(res.reply, 'OK from AI Studio');
});

test('gemini: Vertex-bound AQ. key succeeds directly without fallback', async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'OK from Vertex' }] } }],
      }),
    };
  };

  const res = await callGeminiAPI({
    apiKey: 'AQ.VertexKey',
    model: 'gemini-2.5-flash',
    contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    fetchImpl: mockFetch,
  });

  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('aiplatform.googleapis.com'));
  assert.equal(res.endpointId, 'vertex_express');
  assert.equal(res.text, 'OK from Vertex');
});

test('generators: offline demo chat, handoff package, and docs generate valid Markdown', () => {
  const project = createSampleProject();
  const reply = buildDemoChatReply({ project, modeId: 'plan', userText: 'MVP構成を考えたい' });
  assert.ok(reply.includes('デモモード応答'));

  const handoff = buildLocalHandoffMarkdown({
    project,
    handoffType: 'app',
    goalNote: 'GitHub Pages で公開したい',
    docChecks: ['readme', 'architecture', 'user_guide'],
  });
  assert.ok(handoff.includes('# Antigravity 依頼パッケージ:'));
  assert.ok(handoff.includes('`README.md`'));
  assert.ok(handoff.includes('`docs/architecture.md`'));
  assert.ok(handoff.includes('GitHub Pages で公開したい'));

  const archDoc = buildLocalDocumentMarkdown({
    project,
    docTypeId: 'architecture',
    extraContext: 'ゼロ依存ES Modules構成',
  });
  assert.ok(archDoc.includes('```mermaid'));
  assert.ok(archDoc.includes('ゼロ依存ES Modules構成'));
});

test('github issue publisher: validates inputs and posts expected payload', async () => {
  await assert.rejects(
    () => createGitHubIssue({ repo: 'invalid', token: 'ghp_123', title: 'T', body: 'B' }),
    /owner\/repo/
  );

  let captured = null;
  const mockFetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 201,
      json: async () => ({ number: 42, html_url: 'https://github.com/nuetaro/demo/issues/42' }),
    };
  };

  const issue = await createGitHubIssue({
    repo: 'https://github.com/nuetaro/demo/',
    token: 'ghp_test',
    title: 'Test Handoff',
    body: '# Body',
    fetchImpl: mockFetch,
  });

  assert.equal(issue.number, 42);
  assert.equal(captured.url, 'https://api.github.com/repos/nuetaro/demo/issues');
  assert.equal(JSON.parse(captured.init.body).labels[0], 'antigravity-handoff');
});

test('escapeHtml: escapes all critical HTML characters', () => {
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});
