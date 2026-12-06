// Run: node --test code/evaluate.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, share, sheetRows } = require('./evaluate.js');

test('sheetRows: CSV with quotes, commas and line breaks inside fields; blank rows keep their number', () => {
  const csv = '﻿domain,evidence,my_tier\r\na.test,"says ""we make"", gears\nline 2",Hot\r\n,,\r\nb.test,,\r\n';
  assert.deepEqual(sheetRows(csv), [
    { row_number: 2, domain: 'a.test', evidence: 'says "we make", gears\nline 2', my_tier: 'Hot' },
    { row_number: 3, domain: '', evidence: '', my_tier: '' },
    { row_number: 4, domain: 'b.test', evidence: '', my_tier: '' },
  ]);
});

const row = (n, tool, mine, toolTier, myTier) => ({
  row_number: n, domain: `d${n}.test`, enriched_at: 'x',
  is_manufacturer: tool, my_is_manufacturer: mine, tier: toolTier, my_tier: myTier,
});

test('share: percentages are cut, never rounded up', () => {
  assert.deepEqual(share(2, 3), { agree: 2, n: 3, percent: 66.6 });
  assert.deepEqual(share(0, 0), { agree: 0, n: 0, percent: null });
});

test('agreement, confusion tables, baseline and disagreements', () => {
  const r = evaluate([
    row(2, 'true', 'true', 'Hot', 'Hot'),
    row(3, 'true', 'FALSE', 'Hot', 'Not a lead'),
    row(4, 'unknown', 'true', 'Not a lead', 'warm'),
    row(5, 'false', false, 'Not a lead', 'Not a lead'),
    row(6, 'unknown', 'false', 'Not a lead', 'Not a lead'),
  ]);
  assert.equal(r.rows, 5);
  assert.deepEqual(r.unlabelled, []);
  assert.deepEqual(r.manufacturer.overall, { agree: 2, n: 5, percent: 40 });
  assert.deepEqual(r.manufacturer.where_tool_answered, { agree: 2, n: 3, percent: 66.6 });
  assert.deepEqual(r.manufacturer.baseline, { agree: 3, n: 5, percent: 60 });
  assert.deepEqual(r.manufacturer.confusion, { true: { true: 1, false: 1 }, false: { true: 0, false: 1 }, unknown: { true: 1, false: 1 } });
  assert.deepEqual(r.tier.overall, { agree: 3, n: 5, percent: 60 });
  assert.equal(r.tier.confusion.Hot['Not a lead'], 1);
  assert.equal(r.tier.confusion['Not a lead'].Warm, 1);
  assert.deepEqual(r.disagreements.map((d) => [d.row, d.field]), [[3, 'is_manufacturer'], [3, 'tier'], [4, 'is_manufacturer'], [4, 'tier'], [6, 'is_manufacturer']]);
});

test('blank or mistyped labels are reported and left out, not counted as agreement', () => {
  const r = evaluate([row(2, 'true', '', 'Hot', ''), row(3, 'true', 'yes', 'Hot', 'hot'), { row_number: 4, domain: 'e.test', enriched_at: '' }]);
  assert.deepEqual(r.unlabelled, [2, 3]);
  assert.deepEqual([r.manufacturer.overall.n, r.tier.overall.n], [0, 1]);
});
