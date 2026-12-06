// Run: node --test code/check-setup.test.js
// Fake keys are built at run time so this file never contains a key-shaped string.
const test = require('node:test');
const assert = require('node:assert/strict');
const { findSecrets, FORBIDDEN_FILE } = require('./check-setup.js');

test('findSecrets: key shapes are found by name; placeholders are not', () => {
  assert.deepEqual(findSecrets(`key=${'AIza'}${'x'.repeat(35)}`), ['Google API key']);
  assert.deepEqual(findSecrets(`"value": "${'tvly-'}${'a1'.repeat(12)}"`), ['Tavily key']);
  assert.deepEqual(findSecrets(`${'sk-'}${'b2'.repeat(12)}`), ['OpenAI-style key (DeepSeek)']);
  assert.deepEqual(findSecrets('value Bearer <key>; SPREADSHEET_ID_PLACEHOLDER; risk-free; [FILL IN]'), []);
});

test('FORBIDDEN_FILE: secret and sender files are caught, the example config is not', () => {
  for (const f of ['.env', 'n8n/.env.local', 'credentials.json', 'x/client_secret_123.json', 'code/outreach-config.json', 'server.pem']) assert.ok(FORBIDDEN_FILE.test(f), f);
  for (const f of ['.env.example', 'code/outreach-config.example.json', 'code/scoring-config.json']) assert.ok(!FORBIDDEN_FILE.test(f), f);
});
