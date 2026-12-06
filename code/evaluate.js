// Compares the tool's answers with hand labels typed into the Sheet. Pure functions.

const EVAL_COLUMNS = ['my_is_manufacturer', 'my_tier'];
const MANUFACTURER_TOOL = ['true', 'false', 'unknown'];
const MANUFACTURER_MINE = ['true', 'false'];
const TIERS = ['Hot', 'Warm', 'Cold', 'Not a lead'];

const text = (v) => String(v == null ? '' : v).trim().toLowerCase();
// '' when the cell is blank or not one of the allowed values.
const asBool = (v) => (MANUFACTURER_MINE.includes(text(v)) ? text(v) : '');
const asTier = (v) => TIERS.find((t) => t.toLowerCase() === text(v)) || '';

// A share as an exact fraction; the percentage is cut (not rounded up) to one decimal.
function share(agree, n) {
  return { agree, n, percent: n ? Math.floor((agree * 1000) / n) / 10 : null };
}

function table(rows, toolValues, mineValues, tool, mine) {
  return Object.fromEntries(toolValues.map((t) => [t, Object.fromEntries(
    mineValues.map((m) => [m, rows.filter((r) => tool(r) === t && mine(r) === m).length]),
  )]));
}

// rows: Sheet rows as objects, each with row_number. Only rows the tool has processed are compared.
function evaluate(rows) {
  const done = (rows || []).filter((r) => text(r.domain) && text(r.enriched_at));
  const toolManu = (r) => asBool(r.is_manufacturer) || 'unknown';
  const toolTier = (r) => asTier(r.tier);

  const manu = done.filter((r) => asBool(r.my_is_manufacturer));
  const known = manu.filter((r) => toolManu(r) !== 'unknown');
  const tier = done.filter((r) => asTier(r.my_tier) && toolTier(r));
  const agreeManu = (r) => toolManu(r) === asBool(r.my_is_manufacturer);
  const agreeTier = (r) => toolTier(r) === asTier(r.my_tier);
  // What always giving the most common hand label would score: a floor to compare against.
  const baseline = (list, values, mine) => share(Math.max(0, ...values.map((v) => list.filter((r) => mine(r) === v).length)), list.length);

  return {
    rows: done.length,
    unlabelled: done.filter((r) => !asBool(r.my_is_manufacturer) || !asTier(r.my_tier)).map((r) => r.row_number),
    manufacturer: {
      overall: share(manu.filter(agreeManu).length, manu.length),
      where_tool_answered: share(known.filter(agreeManu).length, known.length),
      baseline: baseline(manu, MANUFACTURER_MINE, (r) => asBool(r.my_is_manufacturer)),
      confusion: table(manu, MANUFACTURER_TOOL, MANUFACTURER_MINE, toolManu, (r) => asBool(r.my_is_manufacturer)),
    },
    tier: {
      overall: share(tier.filter(agreeTier).length, tier.length),
      baseline: baseline(tier, TIERS, (r) => asTier(r.my_tier)),
      confusion: table(tier, TIERS, TIERS, toolTier, (r) => asTier(r.my_tier)),
    },
    disagreements: [
      ...manu.filter((r) => !agreeManu(r)).map((r) => ({ row: r.row_number, field: 'is_manufacturer', tool: toolManu(r), mine: asBool(r.my_is_manufacturer) })),
      ...tier.filter((r) => !agreeTier(r)).map((r) => ({ row: r.row_number, field: 'tier', tool: toolTier(r), mine: asTier(r.my_tier) })),
    ].sort((a, b) => a.row - b.row),
  };
}

// A Google Sheets CSV download: quoted fields, "" escapes and line breaks inside quotes.
function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { field += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (quoted || (c !== ',' && c !== '\n' && c !== '\r')) field += c;
    else if (c === ',') { rows[rows.length - 1].push(field); field = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(field); field = ''; rows.push([]); }
  }
  if (field || rows[rows.length - 1].length) rows[rows.length - 1].push(field);
  return rows.filter((r) => r.length); // blank lines stay as rows so row numbers match the Sheet
}

// CSV text -> row objects like the Google Sheets node returns (row_number 2 is the first data row).
function sheetRows(text) {
  const [header, ...data] = parseCsv(text.replace(/^﻿/, ''));
  return data.map((cells, i) => ({ row_number: i + 2, ...Object.fromEntries(header.map((h, j) => [h.trim(), cells[j] ?? ''])) }));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { EVAL_COLUMNS, TIERS, share, evaluate, parseCsv, sheetRows };
  // Run: node code/evaluate.js leads.csv   (Google Sheets: leads tab, File > Download > CSV)
  if (require.main === module) {
    const file = process.argv[2];
    if (!file) {
      console.error('Usage: node code/evaluate.js <leads tab downloaded as CSV>');
      process.exit(1);
    }
    console.log(JSON.stringify(evaluate(sheetRows(require('fs').readFileSync(file, 'utf8'))), null, 2));
  }
}
