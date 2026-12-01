// Generates workflows/discovery.json and workflows/setup-sheet.json so the Code nodes contain
// the exact, tested logic of code/discovery.js. Run: node code/build-discovery.js
// SPREADSHEET_ID (env) is wired into the nodes; default is a placeholder.
// OUT_DIR (env) defaults to workflows/. Use an out-of-repo dir for builds with the real ID.
const fs = require('fs');
const path = require('path');
const { SHEET_COLUMNS } = require('./discovery.js');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || 'SPREADSHEET_ID_PLACEHOLDER';
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, '..', 'workflows');

const lib = fs
  .readFileSync(path.join(__dirname, 'discovery.js'), 'utf8')
  .split('if (typeof module')[0]
  .trimEnd();

const buildQueriesCode = `${lib}

const form = $('Discovery form').first().json;
const industry = form['Industry'];
const city = form['City'];
const maxCompanies = clampCount(form['Number of companies']);
return buildQueries(industry, city).map((query) => ({
  json: { query, industry, city, maxCompanies, body: buildTavilyBody(query) },
}));`;

const filterCode = `${lib}

const params = $('Build queries').first().json;
const responses = $input.all().map((i) => i.json);
const existingRows = $('Read existing leads').all().map((i) => i.json);
const out = processResults({
  responses, existingRows,
  industry: params.industry, city: params.city, maxCompanies: params.maxCompanies,
  now: new Date().toISOString(),
});
if (out.stats.failed_searches === responses.length) {
  throw new Error('All Tavily searches failed. Check the Tavily credential and quota.');
}
return [{ json: out }];`;

const sheet = (extra) => ({
  documentId: { __rl: true, mode: 'id', value: SPREADSHEET_ID },
  sheetName: { __rl: true, mode: 'name', value: 'leads' },
  ...extra,
});
const sheetsCred = { googleSheetsOAuth2Api: { id: '6gqDmjlTXcBA2mUU', name: 'Google Sheets account' } };

const nodes = [
  {
    id: 'b1f0c0a1-0001-4000-8000-000000000001', name: 'Discovery form',
    type: 'n8n-nodes-base.formTrigger', typeVersion: 2.5, position: [0, 0],
    webhookId: 'b1f0c0a1-0000-4000-8000-0000000000aa',
    parameters: {
      formTitle: 'Find companies',
      formDescription: 'Industry and city to search. Up to 3 Tavily searches per run; new companies are appended to the leads sheet.',
      formFields: {
        values: [
          { fieldLabel: 'Industry', fieldType: 'text', placeholder: 'e.g. steel fabrication', requiredField: true },
          { fieldLabel: 'City', fieldType: 'text', placeholder: 'e.g. Nagpur', requiredField: true },
          { fieldLabel: 'Number of companies', fieldType: 'number', defaultValue: '20', placeholder: '20 (maximum 30)' },
        ],
      },
      options: { buttonLabel: 'Find companies' },
    },
  },
  {
    id: 'b1f0c0a1-0002-4000-8000-000000000002', name: 'Read existing leads',
    type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [220, 0],
    alwaysOutputData: true, // header-only sheet returns no rows; keep the flow going
    credentials: sheetsCred,
    parameters: sheet({ resource: 'sheet', operation: 'read', options: {} }),
  },
  {
    id: 'b1f0c0a1-0003-4000-8000-000000000003', name: 'Build queries',
    type: 'n8n-nodes-base.code', typeVersion: 2, position: [440, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: buildQueriesCode },
  },
  {
    id: 'b1f0c0a1-0004-4000-8000-000000000004', name: 'Tavily search',
    type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [660, 0],
    onError: 'continueRegularOutput', // one failed search must not stop the others
    credentials: { httpHeaderAuth: { id: 'weE3VGEv3IyqT2Mn', name: 'Tavily' } },
    parameters: {
      method: 'POST',
      url: 'https://api.tavily.com/search',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.body) }}',
      options: { timeout: 30000 },
    },
  },
  {
    id: 'b1f0c0a1-0005-4000-8000-000000000005', name: 'Filter and dedupe',
    type: 'n8n-nodes-base.code', typeVersion: 2, position: [880, 0],
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: filterCode },
  },
  {
    id: 'b1f0c0a1-0006-4000-8000-000000000006', name: 'One row per company',
    type: 'n8n-nodes-base.splitOut', typeVersion: 1, position: [1100, 0],
    parameters: { fieldToSplitOut: 'rows', options: {} },
  },
  {
    id: 'b1f0c0a1-0007-4000-8000-000000000007', name: 'Append new companies',
    type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [1320, 0],
    credentials: sheetsCred,
    parameters: sheet({
      resource: 'sheet', operation: 'append',
      columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [] },
      options: {},
    }),
  },
];

const chain = nodes.map((n) => n.name);
const connections = {};
chain.slice(0, -1).forEach((name, i) => {
  connections[name] = { main: [[{ node: chain[i + 1], type: 'main', index: 0 }]] };
});

const settings = { executionOrder: 'v1', timezone: 'Asia/Kolkata' };
const discovery = { id: '31HV53A5PwTmh6jc', name: 'Discovery', nodes, connections, active: false, settings };

// One-time setup: add the "leads" tab and write the header row. Safe to re-run:
// if the tab already exists that call fails (continue on error) and the headers are rewritten.
const sheetsApi = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`;
const googleHttp = (id, name, position, params, extra = {}) => ({
  id, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position,
  credentials: sheetsCred, ...extra,
  parameters: {
    authentication: 'predefinedCredentialType', nodeCredentialType: 'googleSheetsOAuth2Api',
    sendBody: true, specifyBody: 'json', options: { timeout: 30000 }, ...params,
  },
});
const setup = {
  id: 'SalesSheetSetup1',
  name: 'Setup sheet (run once)',
  nodes: [
    { id: 'b1f0c0a1-0101-4000-8000-000000000101', name: 'Run setup', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
    googleHttp('b1f0c0a1-0102-4000-8000-000000000102', 'Add leads tab', [220, 0], {
      method: 'POST', url: `${sheetsApi}:batchUpdate`,
      jsonBody: JSON.stringify({ requests: [{ addSheet: { properties: { title: 'leads' } } }] }),
    }, { onError: 'continueRegularOutput' }),
    googleHttp('b1f0c0a1-0103-4000-8000-000000000103', 'Write header row', [440, 0], {
      method: 'PUT', url: `${sheetsApi}/values/leads!A1:H1?valueInputOption=RAW`,
      jsonBody: JSON.stringify({ values: [SHEET_COLUMNS] }),
    }),
  ],
  connections: {
    'Run setup': { main: [[{ node: 'Add leads tab', type: 'main', index: 0 }]] },
    'Add leads tab': { main: [[{ node: 'Write header row', type: 'main', index: 0 }]] },
  },
  active: false,
  settings,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [file, wf] of [['discovery.json', discovery], ['setup-sheet.json', setup]]) {
  fs.writeFileSync(path.join(OUT_DIR, file), JSON.stringify(wf, null, 2) + '\n');
  console.log('wrote', path.join(OUT_DIR, file));
}
