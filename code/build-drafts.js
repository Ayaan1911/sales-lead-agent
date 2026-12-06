// Generates drafts.json so the Code nodes contain the exact, tested logic of code/outreach.js.
// Run: node code/build-drafts.js
// SPREADSHEET_ID and OUT_DIR (env) work as in the other build scripts.
// Sender details: a build written inside the repo (the committed workflows/drafts.json) always gets the
// placeholders from outreach-config.example.json. Only a build with OUT_DIR outside the repo reads the
// real, git-ignored code/outreach-config.json. After editing it, rebuild that way and re-import.
// The workflow only ever creates Gmail drafts; code/drafts.test.js fails if a send node appears.
const fs = require('fs');
const path = require('path');
const { SHEET_COLUMNS } = require('./discovery.js');
const { ENRICH_COLUMNS } = require('./enrichment.js');
const { SCORE_COLUMNS } = require('./scoring.js');
const { DRAFT_COLUMNS } = require('./outreach.js');
const { SWITCH_NOTE, llmSettingsNode, callLlmNode } = require('./llm-nodes.js');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'SPREADSHEET_ID_PLACEHOLDER';
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, '..', 'workflows');

const lib = fs
  .readFileSync(path.join(__dirname, 'outreach.js'), 'utf8')
  .split('if (typeof module')[0]
  .trimEnd();
const fromRepo = path.relative(path.join(__dirname, '..'), path.resolve(OUT_DIR));
const insideRepo = !(fromRepo === '..' || fromRepo.startsWith('..' + path.sep) || path.isAbsolute(fromRepo));
const configFile = insideRepo
  ? path.join(__dirname, 'outreach-config.example.json')
  : process.env.OUTREACH_CONFIG || path.join(__dirname, 'outreach-config.json'); // env: used by tests
if (!fs.existsSync(configFile)) throw new Error('Missing ' + configFile + ': copy code/outreach-config.example.json to code/outreach-config.json and fill it in.');
// Place names (for the short area in the email) are read from the scoring config; the rubric is not changed.
const { target_places, partial_places } = require('./scoring-config.json').location;
const config = { ...JSON.parse(fs.readFileSync(configFile, 'utf8')), places: [...target_places, ...partial_places] };
const code = (body) => `${lib}\n\nconst CONFIG = ${JSON.stringify(config, null, 2)};\n\n${body}`;

// ---- Code node bodies (n8n globals live here, never in the tested lib) ----
const checkSenderCode = code(`const missing = missingSender(CONFIG.sender);
if (missing.length) {
  throw new Error('Fill in ' + missing.join(', ') + ' in code/outreach-config.json, rebuild outside the repo and re-import (see README). Nothing was read or drafted.');
}
return $input.all();`);

const pickCode = code(`const picked = pickDraftRows($input.all().map((i) => i.json), CONFIG.max_rows_per_run);
return [
  ...picked.noEmail.map((r) => ({ json: { has_email: false, domain: r.domain, row: draftRow(r.domain, 'no email') } })),
  ...picked.toDraft.map((r) => ({ json: { has_email: true, domain: r.domain, lead: r } })),
];`);

const buildPromptCode = code(`const s = $('LLM settings').first().json;
return { json: { lead: $json.lead, llm_request: buildEmailRequest(s.model, $json.lead, CONFIG, s.use_json_mode === true) } };`);

const checkReplyCode = code(`return { json: checkReply($('Build prompt').item.json.lead, $json, CONFIG) };`);

const draftResultCode = code(`return { json: draftResult($('Check reply').item.json.row, $json, new Date().toISOString()) };`);

// ---- node helpers ----
const sheetsCred = { googleSheetsOAuth2Api: { id: '6gqDmjlTXcBA2mUU', name: 'Google Sheets account' } };
const sheet = (extra) => ({
  documentId: { __rl: true, mode: 'id', value: SPREADSHEET_ID },
  sheetName: { __rl: true, mode: 'name', value: 'leads' },
  ...extra,
});
const id = (n) => `b4f0c0a4-${String(n).padStart(4, '0')}-4000-8000-${String(n).padStart(12, '0')}`;
const codeNode = (n, name, position, jsCode, mode = 'runOnceForEachItem') => ({
  id: id(n), name, type: 'n8n-nodes-base.code', typeVersion: 2, position,
  parameters: { mode, language: 'javaScript', jsCode },
});
const ifNode = (n, name, position, leftValue) => ({
  id: id(n), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [{ id: `c-${n}`, leftValue, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    },
    options: {},
  },
});
const allColumns = [...SHEET_COLUMNS, ...ENRICH_COLUMNS, ...SCORE_COLUMNS, ...DRAFT_COLUMNS];
// source: expression for the object holding domain + the draft columns
const writeRow = (n, name, position, source) => ({
  id: id(n), name, type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position,
  credentials: sheetsCred,
  parameters: sheet({
    resource: 'sheet', operation: 'update',
    columns: {
      mappingMode: 'defineBelow',
      value: Object.fromEntries(['domain', ...DRAFT_COLUMNS].map((c) => [c, `={{ ${source}.${c} }}`])),
      matchingColumns: ['domain'],
      schema: allColumns.map((c) => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true })),
    },
    options: { cellFormat: 'RAW' },
  }),
});

const NOTE = `${SWITCH_NOTE} Sender details and the row limit come from code/outreach-config.json.`;

const nodes = [
  { id: id(1), name: 'Run drafts', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  codeNode(2, 'Check sender details', [200, 0], checkSenderCode, 'runOnceForAllItems'),
  llmSettingsNode(id(3), [400, 0], [], NOTE),
  {
    id: id(4), name: 'Read leads', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [600, 0],
    alwaysOutputData: true, credentials: sheetsCred,
    parameters: sheet({ resource: 'sheet', operation: 'read', options: {} }),
  },
  codeNode(5, 'Pick rows', [800, 0], pickCode, 'runOnceForAllItems'),
  {
    id: id(6), name: 'Loop Over Rows', type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: [1000, 0],
    parameters: { batchSize: 1, options: {} },
  },
  ifNode(7, 'Has email?', [1200, 120], '={{ $json.has_email }}'),
  codeNode(8, 'Build prompt', [1400, 20], buildPromptCode),
  {
    id: id(9), name: 'Pause before LLM call', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [1600, 20],
    webhookId: 'b4f0c0a4-0000-4000-8000-0000000000bb',
    parameters: { resume: 'timeInterval', amount: "={{ $('LLM settings').first().json.pause_seconds }}", unit: 'seconds' },
  },
  callLlmNode(id(10), [1800, 20]),
  codeNode(11, 'Check reply', [2000, 20], checkReplyCode),
  ifNode(12, 'LLM answered?', [2200, 20], '={{ !$json.skip }}'),
  ifNode(13, 'Reply valid?', [2400, 20], '={{ $json.valid }}'),
  writeRow(14, 'Claim row', [2600, -60], '$json.row'),
  {
    id: id(15), name: 'Create Gmail draft', type: 'n8n-nodes-base.gmail', typeVersion: 2.1, position: [2800, -60],
    // No retry: a repeated call could create a second draft.
    onError: 'continueRegularOutput',
    credentials: { gmailOAuth2: { id: 'o8ETmsFOLctdQRY2', name: 'Gmail account' } },
    parameters: {
      resource: 'draft', operation: 'create', // never change to a send operation
      subject: "={{ $('Check reply').item.json.row.draft_subject }}",
      emailType: 'text',
      message: "={{ $('Check reply').item.json.row.draft_body }}",
      options: { sendTo: "={{ $('Check reply').item.json.to }}" },
    },
  },
  codeNode(16, 'Draft result', [3000, -60], draftResultCode),
  writeRow(17, 'Mark drafted', [3200, -60], '$json'),
  writeRow(18, 'Save status', [2600, 220], '$json.row'),
];

const to = (node) => [{ node, type: 'main', index: 0 }];
const connections = {
  'Run drafts': { main: [to('Check sender details')] },
  'Check sender details': { main: [to('LLM settings')] },
  'LLM settings': { main: [to('Read leads')] },
  'Read leads': { main: [to('Pick rows')] },
  'Pick rows': { main: [to('Loop Over Rows')] },
  'Loop Over Rows': { main: [[], to('Has email?')] }, // output 0 = done, output 1 = next row
  'Has email?': { main: [to('Build prompt'), to('Save status')] },
  'Build prompt': { main: [to('Pause before LLM call')] },
  'Pause before LLM call': { main: [to('Call LLM')] },
  'Call LLM': { main: [to('Check reply')] },
  'Check reply': { main: [to('LLM answered?')] },
  'LLM answered?': { main: [to('Reply valid?'), to('Loop Over Rows')] },
  'Reply valid?': { main: [to('Claim row'), to('Save status')] },
  'Claim row': { main: [to('Create Gmail draft')] },
  'Create Gmail draft': { main: [to('Draft result')] },
  'Draft result': { main: [to('Mark drafted')] },
  'Mark drafted': { main: [to('Loop Over Rows')] },
  'Save status': { main: [to('Loop Over Rows')] },
};

const workflow = {
  id: 'SalesDrafts00001', name: 'Drafts', nodes, connections, active: false,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = path.join(OUT_DIR, 'drafts.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote', out, '| sender details:', insideRepo ? 'placeholders' : 'from ' + path.basename(configFile));
