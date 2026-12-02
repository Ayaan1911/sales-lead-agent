// Run: node --test code/scoring.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const s = require('./scoring.js');
const config = require('./scoring-config.json');

const PAGE = 'https://www.example-works.test/about';
const evidenceFor = (...fields) => fields.map((f) => `${f}: "some quote" (${PAGE})`).join(' | ');

// A fictional enriched row that earns full marks.
const lead = (over = {}) => ({
  domain: 'example-works.test',
  enriched_at: '2026-01-01T00:00:00.000Z',
  is_company_website: 'true',
  is_manufacturer: 'true',
  location_found: 'Plot 1, MIDC Hingna, Nagpur',
  products: 'gear blanks; sheet metal assemblies; CNC turned parts',
  size_signal: '120 employees',
  contact_email: 'sales@example-works.test',
  contact_phone: '+91 712 000 0000',
  evidence: evidenceFor('is_manufacturer', 'location_found', 'products', 'size_signal', 'contact_email'),
  source_pages: PAGE,
  ...over,
});
const run = (over) => s.scoreLead(lead(over), config);
const part = (over, name) => run(over).score_reasons.split('; ').find((p) => p.startsWith(name + ' '));

test('full marks: 100, Hot, reasons list every criterion', () => {
  assert.deepEqual(run(), {
    score: 100,
    tier: 'Hot',
    score_reasons: 'location 25 (Hingna, Nagpur); products 25 (3 matches); size 20 (120 people); contact 20 (business email); evidence 10',
  });
});

test('gate: not scored unless both are true', () => {
  for (const over of [
    { is_company_website: 'false' }, { is_company_website: 'unknown' },
    { is_manufacturer: 'false' }, { is_manufacturer: 'unknown' }, { is_manufacturer: '' }, { is_manufacturer: undefined },
  ]) {
    const r = run(over);
    assert.equal(r.tier, 'Not a lead', JSON.stringify(over));
    assert.equal(r.score, '');
    assert.match(r.score_reasons, /^not scored: is_/);
  }
  assert.equal(run({ is_manufacturer: 'unknown', is_company_website: 'false' }).score_reasons,
    'not scored: is_company_website is false, is_manufacturer is unknown');
});

test('gate: booleans typed into the Sheet by hand are accepted', () => {
  assert.equal(run({ is_company_website: true, is_manufacturer: 'TRUE' }).score, 100);
});

test('location: target, partial, outside, unknown', () => {
  for (const place of config.location.target_places) {
    assert.equal(part({ location_found: `Industrial area, ${place.toUpperCase()}` }, 'location'), `location 25 (${place})`);
  }
  assert.equal(part({ location_found: 'Chakan, Pune' }, 'location'), 'location 10 (Pune: elsewhere in Maharashtra or Chhattisgarh)');
  assert.match(part({ location_found: 'Sirgitti, Chhattisgarh' }, 'location'), /^location 10/);
  assert.equal(part({ location_found: 'Bengaluru, Karnataka' }, 'location'), 'location 0 (outside the target states)');
  assert.match(part({ location_found: 'Durgapur, West Bengal' }, 'location'), /^location 0/);
  assert.equal(part({ location_found: 'unknown' }, 'location'), 'location 0 (unknown)');
});

test('products: credit by number of distinct matching products', () => {
  assert.equal(part({ products: 'unknown' }, 'products'), 'products 0 (unknown)');
  assert.equal(part({ products: 'Wedding invitations; Software' }, 'products'), 'products 0 (0 matches)');
  assert.equal(part({ products: 'Shafts; Software' }, 'products'), 'products 8 (1 match)');
  assert.equal(part({ products: 'Dies and Punches; Corrugated boxes' }, 'products'), 'products 15 (2 matches)');
  assert.equal(part({ products: 'Castings; Forgings; PVC pipes; Spice powder; TMT bars' }, 'products'), 'products 25 (5 matches)');
  assert.equal(part({ products: 'Gears; gears; GEARS' }, 'products'), 'products 8 (1 match)');
  assert.equal(part({ products: 'Steel plant gear casting' }, 'products'), 'products 8 (1 match)'); // one product, many keywords
  assert.match(part({ products: 'Toolbar widgets; Pinterest ads' }, 'products'), /^products 0/); // whole words only
});

test('size: headcount and sites', () => {
  const cases = {
    unknown: 'size 8 (unknown)',
    '200+ skilled people': 'size 20 (200 people)',
    'a team of 45 engineers': 'size 20 (45 people)',
    'No. of employees: 60': 'size 20 (60 people)',
    '50-100 workers': 'size 20 (100 people)',
    '26 to 50 People': 'size 20 (50 people)',
    'more than 300 associates in 5 locations': 'size 20 (300 people)',
    '20 employees': 'size 20 (20 people)',
    '500 employees': 'size 20 (500 people)',
    '4 different locations': 'size 20 (4 locations)',
    'two manufacturing plants': 'size 20 (2 locations)',
    'multiple production units': 'size 20 (several locations)',
    '5 employees': 'size 3 (very small: 5 people)',
    'over 1,200 employees': 'size 3 (very large: 1200 people)',
    '5000 employees across 12 plants': 'size 3 (very large: 5000 people)',
    '15 employees': 'size 8 (borderline: 15 people)',
    '700 employees': 'size 8 (borderline: 700 people)',
  };
  for (const [signal, want] of Object.entries(cases)) assert.equal(part({ size_signal: signal }, 'size'), want, signal);
});

test('size: years, turnover and output figures are not headcounts or sites', () => {
  for (const signal of ['1994', 'Since 1964', 'Established 2001', 'Turnover of Rs 50 crore', '50 units per day', '5000 units', 'ISO 9001:2015 certified facilities']) {
    assert.equal(part({ size_signal: signal }, 'size'), 'size 8 (unknown: no headcount or site count stated)', signal);
  }
});

test('contact: email beats phone, none is 0', () => {
  assert.equal(part({}, 'contact'), 'contact 20 (business email)');
  assert.equal(part({ contact_email: 'unknown', evidence: evidenceFor('contact_phone') }, 'contact'), 'contact 10 (phone only)');
  assert.equal(part({ contact_email: 'unknown', contact_phone: '' }, 'contact'), 'contact 0 (none)');
});

test('evidence: needed for every fact used, and source pages', () => {
  assert.equal(part({}, 'evidence'), 'evidence 10');
  assert.equal(part({ evidence: evidenceFor('is_manufacturer', 'location_found', 'products', 'contact_email') }, 'evidence'),
    'evidence 0 (missing for: size_signal)');
  assert.equal(part({ source_pages: 'unknown' }, 'evidence'), 'evidence 0 (no source pages)');
  assert.match(part({ evidence: 'unknown' }, 'evidence'), /^evidence 0 \(missing for: is_manufacturer,/);
  // unknown facts need no evidence
  assert.equal(part({ size_signal: 'unknown', contact_email: 'unknown', contact_phone: 'unknown', evidence: evidenceFor('is_manufacturer', 'location_found', 'products') }, 'evidence'), 'evidence 10');
});

test('every fact unknown after the gate: Cold, not a crash', () => {
  const r = run({ location_found: 'unknown', products: 'unknown', size_signal: 'unknown', contact_email: 'unknown', contact_phone: 'unknown', evidence: 'unknown', source_pages: 'unknown' });
  assert.deepEqual([r.score, r.tier], [8, 'Cold']);
});

test('tier boundaries', () => {
  const t = (n) => s.tierFor(n, config.tiers);
  assert.deepEqual([t(100), t(70), t(69), t(40), t(39), t(0)], ['Hot', 'Hot', 'Warm', 'Warm', 'Cold', 'Cold']);
});

test('weights and lists come from the config', () => {
  const changed = JSON.parse(JSON.stringify(config));
  changed.location.points = 1;
  changed.location.target_places = ['Indore'];
  changed.tiers.hot_min = 101;
  const r = s.scoreLead(lead({ location_found: 'Indore' }), changed);
  assert.deepEqual([r.score, r.tier], [76, 'Warm']);
});

test('pickRowsToScore: enriched rows only, scored ones only on rescore, one per domain', () => {
  const rows = [
    { domain: 'a.test', enriched_at: 'x', scored_at: '' },
    { domain: 'b.test', enriched_at: '', scored_at: '' },
    { domain: 'c.test', enriched_at: 'x', scored_at: 'y' },
    { domain: 'a.test', enriched_at: 'x' },
    { domain: '', enriched_at: 'x' },
    {},
  ];
  assert.deepEqual(s.pickRowsToScore(rows, false).map((r) => r.domain), ['a.test']);
  assert.deepEqual(s.pickRowsToScore(rows, true).map((r) => r.domain), ['a.test', 'c.test']);
});

test('built workflow: Code node runs in a bare sandbox and returns the four score columns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoring-'));
  execFileSync(process.execPath, [path.join(__dirname, 'build-scoring.js')], { env: { ...process.env, OUT_DIR: dir } });
  const wf = JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8'));
  fs.rmSync(dir, { recursive: true });
  const code = wf.nodes.find((n) => n.name === 'Score rows').parameters.jsCode;
  const context = vm.createContext({
    $: () => ({ first: () => ({ json: { rescore_all: false } }) }),
    $input: { all: () => [{ json: lead() }, { json: lead({ domain: 'other.test', is_manufacturer: 'false' }) }] },
  });
  const out = JSON.parse(vm.runInContext(`JSON.stringify((function () {${code}})())`, context));
  assert.deepEqual(out.map((i) => [i.json.domain, i.json.score, i.json.tier]),
    [['example-works.test', 100, 'Hot'], ['other.test', '', 'Not a lead']]);
  assert.deepEqual(Object.keys(out[0].json), ['domain', ...s.SCORE_COLUMNS]);
});
