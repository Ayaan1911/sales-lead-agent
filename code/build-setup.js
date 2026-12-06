// Generates workflows/setup-sheet.json: creates the "leads" tab and writes every column header.
// Run: node code/build-setup.js
// SPREADSHEET_ID and OUT_DIR (env) work as in the other build scripts.
// Safe to re-run on a Sheet with data: it stops without writing if the existing header row differs.
const fs = require('fs');
const path = require('path');
const { SHEET_COLUMNS } = require('./discovery.js');
const { ENRICH_COLUMNS } = require('./enrichment.js');
const { SCORE_COLUMNS } = require('./scoring.js');
const { DRAFT_COLUMNS } = require('./outreach.js');
const { EVAL_COLUMNS, TIERS } = require('./evaluate.js');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'SPREADSHEET_ID_PLACEHOLDER';
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, '..', 'workflows');
const HEADERS = [...SHEET_COLUMNS, ...ENRICH_COLUMNS, ...SCORE_COLUMNS, ...DRAFT_COLUMNS, ...EVAL_COLUMNS];

const columnLetter = (i) => (i < 26 ? '' : columnLetter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const LAST = columnLetter(HEADERS.length - 1);
const api = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`;

// Dropdowns on the two hand-label columns.
const dropdowns = { my_is_manufacturer: ['true', 'false'], my_tier: TIERS };

const checkCode = `const want = ${JSON.stringify(HEADERS)};
const dropdowns = ${JSON.stringify(dropdowns)};
const have = ($('Read header').first().json.values || [[]])[0];
const wrong = have.findIndex((h, i) => h !== want[i]);
if (wrong >= 0) throw new Error('The header row differs from the expected one at column ' + (wrong + 1) + ' ("' + have[wrong] + '"). Nothing was written.');
const tab = $json.sheets.map((s) => s.properties).find((p) => p.title === 'leads');
const requests = [{ updateSheetProperties: {
  properties: { sheetId: tab.sheetId, gridProperties: { columnCount: Math.max(tab.gridProperties.columnCount, want.length) } },
  fields: 'gridProperties.columnCount',
} }];
for (const [name, values] of Object.entries(dropdowns)) {
  const col = want.indexOf(name);
  requests.push({ setDataValidation: {
    range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
    rule: { condition: { type: 'ONE_OF_LIST', values: values.map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: true },
  } });
}
return { json: { request: { requests } } };`;

const sheetsCred = { googleSheetsOAuth2Api: { id: '6gqDmjlTXcBA2mUU', name: 'Google Sheets account' } };
const id = (n) => `b1f0c0a1-01${String(n).padStart(2, '0')}-4000-8000-${String(100 + n).padStart(12, '0')}`;
const http = (n, name, x, params, extra = {}) => ({
  id: id(n), name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [x, 0],
  credentials: sheetsCred, ...extra,
  parameters: { authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api', options: { timeout: 30000 }, ...params },
});
const post = (url, jsonBody, method = 'POST') => ({ method, url, sendBody: true, specifyBody: 'json', jsonBody });

const nodes = [
  { id: id(1), name: 'Run setup', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
  // fails when the tab already exists, which is fine
  http(2, 'Add leads tab', 200, post(`${api}:batchUpdate`, JSON.stringify({ requests: [{ addSheet: { properties: { title: 'leads' } } }] })), { onError: 'continueRegularOutput' }),
  http(3, 'Read header', 400, { method: 'GET', url: `${api}/values/leads!1:1` }),
  http(4, 'Read tab size', 600, { method: 'GET', url: `${api}?fields=sheets.properties` }),
  { id: id(5), name: 'Check header', type: 'n8n-nodes-base.code', typeVersion: 2, position: [800, 0], parameters: { mode: 'runOnceForEachItem', language: 'javaScript', jsCode: checkCode } },
  http(6, 'Widen tab and add dropdowns', 1000, post(`${api}:batchUpdate`, '={{ JSON.stringify($json.request) }}')),
  http(7, 'Write header row', 1200, post(`${api}/values/leads!A1:${LAST}1?valueInputOption=RAW`, JSON.stringify({ values: [HEADERS] }), 'PUT')),
  http(8, 'Read header back', 1400, { method: 'GET', url: `${api}/values/leads!1:1` }),
];
const connections = Object.fromEntries(
  nodes.slice(0, -1).map((n, i) => [n.name, { main: [[{ node: nodes[i + 1].name, type: 'main', index: 0 }]] }]),
);
const workflow = {
  id: 'SalesSheetSetup1', name: 'Setup sheet', nodes, connections, active: false,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata' },
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = path.join(OUT_DIR, 'setup-sheet.json');
fs.writeFileSync(out, JSON.stringify(workflow, null, 2) + '\n');
console.log('wrote', out, '|', HEADERS.length, 'columns, A to', LAST);
