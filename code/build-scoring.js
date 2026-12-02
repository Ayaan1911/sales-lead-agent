// Generates workflows/scoring.json so the Code node contains the exact, tested logic of
// code/scoring.js and the current code/scoring-config.json. Run: node code/build-scoring.js
// After changing the config, rebuild, re-import and run with rescore_all = true.
// SPREADSHEET_ID and OUT_DIR (env) work as in the other build scripts.
const fs = require('fs');
const path = require('path');
const { SHEET_COLUMNS } = require('./discovery.js');
const { ENRICH_COLUMNS } = require('./enrichment.js');
const { SCORE_COLUMNS } = require('./scoring.js');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'SPREADSHEET_ID_PLACEHOLDER';
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, '..', 'workflows');

const lib = fs
  .readFileSync(path.join(__dirname, 'scoring.js'), 'utf8')
  .split('if (typeof module')[0]
  .trimEnd();
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'scoring-config.json'), 'utf8'));

const scoreCode = `${lib}

const CONFIG = ${JSON.stringify(config, null, 2)};

const rescoreAll = $('Scoring settings').first().json.rescore_all === true;
const now = new Date().toISOString();
return pickRowsToScore($input.all().map((i) => i.json), rescoreAll)
  .map((row) => ({ json: toScoreRow(row, CONFIG, now) }));`;

const sheetsCred = { googleSheetsOAuth2Api: { id: '6gqDmjlTXcBA2mUU', name: 'Google Sheets account' } };
const sheet = (extra) => ({
  documentId: { __rl: true, mode: 'id', value: SPREADSHEET_ID },
  sheetName: { __rl: true, mode: 'name', value: 'leads' },
  ...extra,
});
const id = (n) => `b3f0c0a3-${String(n).padStart(4, '0')}-4000-8000-${String(n).padStart(12, '0')}`;
const allColumns = [...SHEET_COLUMNS, ...ENRICH_COLUMNS, ...SCORE_COLUMNS];

const NOTE = 'rescore_all = false scores only rows with an empty scored_at. Set it to true after changing the rubric '
  + '(rebuild and re-import first) or after re-enriching rows. No LLM is used.';

const nodes = [
  { id: id(1), name: 'Run scoring', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  {
    id: id(2), name: 'Scoring settings', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220, 0],
    parameters: {
      assignments: { assignments: [
        { id: 'a1', name: 'rescore_all', type: 'boolean', value: false },
        { id: 'a2', name: 'note', type: 'string', value: NOTE },
      ] },
      includeOtherFields: false, options: {},
    },
  },
  {
    id: id(3), name: 'Read leads', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [440, 0],
    alwaysOutputData: true, credentials: sheetsCred,
    parameters: sheet({ resource: 'sheet', operation: 'read', options: {} }),
  },
  {
    id: id(4), name: 'Score rows', type: 'n8n-nodes-base.code', typeVersion: 2, position: [660, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: scoreCode },
  },
  {
    id: id(5), name: 'Write scores', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [880, 0],
    credentials: sheetsCred,
    parameters: sheet({
      resource: 'sheet', operation: 'update',
      columns: {
        mappingMode: 'defineBelow',
        value: Object.fromEntries(['domain', ...SCORE_COLUMNS].map((c) => [c, `={{ $json.${c} }}`])),
        matchingColumns: ['domain'],
        schema: allColumns.map((c) => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true })),
      },
      options: { cellFormat: 'RAW' },
    }),
  },
];

const connections = Object.fromEntries(
  nodes.slice(0, -1).map((n, i) => [n.name, { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] }]),
);

const workflow = {
  id: 'SalesScoring0001', name: 'Scoring', nodes, connections, active: false,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = path.join(OUT_DIR, 'scoring.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote', out);
