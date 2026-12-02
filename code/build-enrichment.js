// Generates workflows/enrichment.json so the Code nodes contain the exact, tested logic of
// code/enrichment.js. Run: node code/build-enrichment.js
// SPREADSHEET_ID (env) is wired into the Sheets nodes; default is a placeholder.
// OUT_DIR (env) defaults to workflows/. Use an out-of-repo dir for builds with the real ID.
const fs = require('fs');
const path = require('path');
const { ENRICH_COLUMNS } = require('./enrichment.js');
const { SHEET_COLUMNS } = require('./discovery.js');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'SPREADSHEET_ID_PLACEHOLDER';
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, '..', 'workflows');

const lib = fs
  .readFileSync(path.join(__dirname, 'enrichment.js'), 'utf8')
  .split('if (typeof module')[0]
  .trimEnd();
const code = (body) => `${lib}\n\n${body}`;

// ---- Code node bodies (n8n globals live here, never in the tested lib) ----
const pickRowsCode = code(`const s = $('LLM settings').first().json;
return pickRows($input.all().map((i) => i.json), s.max_rows).map((json) => ({ json }));`);

// With responseFormat "text" + fullResponse, n8n's HTTP node puts the page in `data` (not `body`).
const okResponse = `const okPage = (r) => !r.error && r.statusCode >= 200 && r.statusCode < 300 && typeof r.data === 'string';`;

const findSecondCode = code(`${okResponse}
const lead = $('Loop Over Leads').item.json;
const hp = $json; // homepage response (full response) or { error }
const website = lead.website || ('https://' + lead.domain);
const ok = okPage(hp);
const second = (ok && findSecondPageUrl(hp.data, website)) || (originOf(website) + '/about-us');
return { json: {
  lead, second_url: second,
  home: { url: website, ok, status: hp.statusCode || null, text: ok ? htmlToText(hp.data) : '' },
} };`);

const buildPromptCode = code(`${okResponse}
const prev = $('Find second page').item.json;
const s = $('LLM settings').first().json;
const second = $json; // second page response (full response) or { error }
const candidates = [{ url: prev.home.url, text: prev.home.text }];
if (okPage(second) && prev.second_url !== prev.home.url) {
  candidates.push({ url: prev.second_url, text: htmlToText(second.data) });
}
const pages = candidates
  .map((p) => ({ url: p.url, text: trimForLlm(p.text) }))
  .filter((p) => p.text.length >= 80);
const lead = prev.lead;
return { json: {
  domain: lead.domain, pages, has_text: pages.length > 0,
  llm_request: pages.length ? buildRequest(s.model, lead, pages, s.use_json_mode === true) : null,
} };`);

const buildResultCode = code(`const ctx = $('Build prompt').item.json;
const domain = ctx.domain;
const now = new Date().toISOString();
const done = (result, note) => ({ json: { skip: false, domain, note, row: toSheetRow(domain, result, now) } });
if (!ctx.has_text) {
  return done(unknownResult('no page text could be fetched from the homepage or the second page', []), 'no page text');
}
const resp = $json; // LLM response, or { error } when the call failed after its retries
if (resp.error) {
  // Not the page's fault (rate limit, outage): leave the row empty so the next run retries it.
  return { json: { skip: true, domain, note: 'LLM call failed, row left for the next run: ' + String((resp.error && resp.error.message) || resp.error).slice(0, 200) } };
}
const content = resp.choices && resp.choices[0] && resp.choices[0].message && resp.choices[0].message.content;
const v = validateReply(content, ctx.pages, domain);
if (!v.ok) return done(unknownResult('LLM reply rejected: ' + v.error, ctx.pages), 'rejected: ' + v.error);
return done(v.result, 'ok');`);

// ---- node helpers ----
const sheetsCred = { googleSheetsOAuth2Api: { id: '6gqDmjlTXcBA2mUU', name: 'Google Sheets account' } };
const sheet = (extra) => ({
  documentId: { __rl: true, mode: 'id', value: SPREADSHEET_ID },
  sheetName: { __rl: true, mode: 'name', value: 'leads' },
  ...extra,
});
const id = (n) => `b2f0c0a2-${String(n).padStart(4, '0')}-4000-8000-${String(n).padStart(12, '0')}`;
const fetchPage = (n, name, position, url) => ({
  id: id(n), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position,
  onError: 'continueRegularOutput', // a failed fetch must not stop the run
  parameters: {
    method: 'GET', url, sendHeaders: true,
    headerParameters: { parameters: [
      { name: 'User-Agent', value: 'Mozilla/5.0 (compatible; SalesLeadAgent/1.0)' },
      { name: 'Accept', value: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
    ] },
    options: { timeout: 15000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } },
  },
});
const code2 = (n, name, position, jsCode, mode) => ({
  id: id(n), name, type: 'n8n-nodes-base.code', typeVersion: 2, position,
  parameters: { mode, language: 'javaScript', jsCode },
});
const ifNode = (n, name, position, leftValue, operation) => ({
  id: id(n), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [{ id: `c-${n}`, leftValue, rightValue: '', operator: { type: 'boolean', operation, singleValue: true } }],
      combinator: 'and',
    },
    options: {},
  },
});

const allColumns = [...SHEET_COLUMNS, ...ENRICH_COLUMNS];
const updateColumns = ['domain', ...ENRICH_COLUMNS];

const NOTE = 'To switch LLM provider change base_url and model here, then put the new key in the n8n credential "LLM" '
  + '(Header Auth: name Authorization, value Bearer <key>). Nothing else changes. '
  + 'Gemini: base_url https://generativelanguage.googleapis.com/v1beta/openai/ , model gemini-3.5-flash-lite. '
  + 'DeepSeek: base_url https://api.deepseek.com , model deepseek-flash (use_json_mode true is optional). '
  + 'pause_seconds is the wait before each LLM call; raise it if you see HTTP 429. max_rows is capped at 10.';

const nodes = [
  { id: id(1), name: 'Run enrichment', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  {
    id: id(2), name: 'LLM settings', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220, 0],
    parameters: {
      assignments: { assignments: [
        { id: 'a1', name: 'base_url', type: 'string', value: 'https://generativelanguage.googleapis.com/v1beta/openai/' },
        { id: 'a2', name: 'model', type: 'string', value: 'gemini-3.5-flash-lite' },
        { id: 'a3', name: 'use_json_mode', type: 'boolean', value: false },
        { id: 'a4', name: 'pause_seconds', type: 'number', value: 10 },
        { id: 'a5', name: 'max_rows', type: 'number', value: 10 },
        { id: 'a6', name: 'note', type: 'string', value: NOTE },
      ] },
      includeOtherFields: false, options: {},
    },
  },
  {
    id: id(3), name: 'Read leads', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [440, 0],
    alwaysOutputData: true, credentials: sheetsCred,
    parameters: sheet({ resource: 'sheet', operation: 'read', options: {} }),
  },
  code2(4, 'Pick rows', [660, 0], pickRowsCode, 'runOnceForAllItems'),
  {
    id: id(5), name: 'Loop Over Leads', type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: [880, 0],
    parameters: { batchSize: 1, options: {} },
  },
  fetchPage(6, 'Fetch homepage', [1100, 120], "={{ $json.website || ('https://' + $json.domain) }}"),
  code2(7, 'Find second page', [1320, 120], findSecondCode, 'runOnceForEachItem'),
  fetchPage(8, 'Fetch second page', [1540, 120], '={{ $json.second_url }}'),
  code2(9, 'Build prompt', [1760, 120], buildPromptCode, 'runOnceForEachItem'),
  ifNode(10, 'Has page text?', [1980, 120], '={{ $json.has_text }}', 'true'),
  {
    id: id(11), name: 'Pause before LLM call', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [2200, 20],
    webhookId: 'b2f0c0a2-0000-4000-8000-0000000000bb',
    parameters: { resume: 'timeInterval', amount: "={{ $('LLM settings').first().json.pause_seconds }}", unit: 'seconds' },
  },
  {
    id: id(12), name: 'Call LLM', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [2420, 20],
    // Built-in retry covers HTTP 429 and 5xx. n8n caps the wait between tries at 5 s (5 tries max);
    // pause_seconds keeps the request rate low enough that this is rarely needed.
    retryOnFail: true, maxTries: 5, waitBetweenTries: 5000,
    onError: 'continueRegularOutput', // after the retries the row is skipped, the run continues
    credentials: { httpHeaderAuth: { id: 'ftp0dyqMFjQFnJm0', name: 'LLM' } },
    parameters: {
      method: 'POST',
      url: "={{ $('LLM settings').first().json.base_url.replace(/\\/+$/, '') + '/chat/completions' }}",
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.llm_request) }}',
      options: { timeout: 90000 },
    },
  },
  code2(13, 'Build result', [2640, 120], buildResultCode, 'runOnceForEachItem'),
  ifNode(14, 'Write row?', [2860, 120], '={{ $json.skip }}', 'false'),
  {
    id: id(15), name: 'Update lead row', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [3080, 20],
    credentials: sheetsCred,
    parameters: sheet({
      resource: 'sheet', operation: 'update',
      columns: {
        mappingMode: 'defineBelow',
        value: Object.fromEntries(updateColumns.map((c) => [c, `={{ $json.row.${c} }}`])),
        matchingColumns: ['domain'],
        schema: allColumns.map((c) => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true })),
      },
      options: { cellFormat: 'RAW' }, // store text as typed; "+91..." must not become a formula or number
    }),
  },
];

const link = (node, index = 0) => ({ node, type: 'main', index });
const connections = {
  'Run enrichment': { main: [[link('LLM settings')]] },
  'LLM settings': { main: [[link('Read leads')]] },
  'Read leads': { main: [[link('Pick rows')]] },
  'Pick rows': { main: [[link('Loop Over Leads')]] },
  'Loop Over Leads': { main: [[], [link('Fetch homepage')]] }, // output 0 = done, output 1 = next row
  'Fetch homepage': { main: [[link('Find second page')]] },
  'Find second page': { main: [[link('Fetch second page')]] },
  'Fetch second page': { main: [[link('Build prompt')]] },
  'Build prompt': { main: [[link('Has page text?')]] },
  'Has page text?': { main: [[link('Pause before LLM call')], [link('Build result')]] },
  'Pause before LLM call': { main: [[link('Call LLM')]] },
  'Call LLM': { main: [[link('Build result')]] },
  'Build result': { main: [[link('Write row?')]] },
  'Write row?': { main: [[link('Update lead row')], [link('Loop Over Leads')]] },
  'Update lead row': { main: [[link('Loop Over Leads')]] },
};

const workflow = {
  id: 'SalesEnrich00001', name: 'Enrichment', nodes, connections, active: false,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = path.join(OUT_DIR, 'enrichment.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote', out);
