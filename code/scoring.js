// Scoring logic: a fixed weighted rubric over the enrichment columns. No LLM.
// Pure functions, no n8n globals. Every weight and list comes from code/scoring-config.json.
// code/build-scoring.js pastes this file and the config into the workflow's Code node.

const SCORE_COLUMNS = ['score', 'tier', 'score_reasons', 'scored_at'];
const NOT_A_LEAD = 'Not a lead';
const NUMBER_WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// '' for blank or "unknown".
function known(v) {
  const s = String(v == null ? '' : v).trim();
  return s.toLowerCase() === 'unknown' ? '' : s;
}
function isTrue(v) {
  return known(v).toLowerCase() === 'true';
}
function words(s) {
  return ' ' + String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
}
// Position of a whole word or phrase, allowing a plural "s" / "es". -1 if absent.
function findWord(hay, needle) {
  const n = words(needle).trim();
  const m = new RegExp(` ${n}(s|es)? `).exec(hay);
  return m ? m.index : -1;
}
function alternation(list) {
  return '(?:' + list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[ -]+')).join('|') + ')';
}
const part = (name, points, note) => ({ name, points, note });

function scoreLocation(value, c) {
  const text = known(value);
  if (!text) return part('location', 0, 'unknown');
  const hay = words(text);
  const hits = (list) => list
    .map((p) => ({ p, at: findWord(hay, p) }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((h) => h.p);
  const target = hits(c.target_places);
  if (target.length) return part('location', c.points, target.join(', '));
  const near = hits(c.partial_places);
  if (near.length) return part('location', c.partial_points, `${near.join(', ')}: elsewhere in Maharashtra or Chhattisgarh`);
  return part('location', 0, 'outside the target states');
}

function scoreProducts(value, c) {
  const text = known(value);
  if (!text) return part('products', 0, 'unknown');
  const keywords = Object.values(c.keywords).flat();
  const distinct = [...new Set(text.split(';').map((p) => words(p)).filter((p) => p.trim()))];
  const n = distinct.filter((p) => keywords.some((k) => findWord(p, k) >= 0)).length;
  const table = c.points_by_match_count;
  return part('products', table[Math.min(n, table.length - 1)], `${n} ${n === 1 ? 'match' : 'matches'}`);
}

// Reads headcount and number of sites from the size text as stated. Years and turnover are ignored
// because a number only counts next to a people word or a site word.
// ponytail: regex on common phrasings; extend the word lists in the config when a real one is missed.
function parseSize(value, c) {
  const text = known(value).toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const all = (pattern) => [...text.matchAll(new RegExp(pattern, 'g'))].map((m) => m[1]);
  const people = alternation(c.employee_words);
  const employees = [
    ...all(`(\\d+)\\s*\\+?\\s*(?:${alternation(c.employee_adjectives)}\\s+){0,3}${people}\\b`),
    ...all(`\\b${alternation(c.employee_prefixes)}\\s*(?:about|around|over|nearly|approximately|more than)?\\s*(\\d+)`),
    ...all(`\\b${people}\\s*[:=]\\s*(\\d+)`),
  ].map(Number);
  const siteAdj = `(?:${alternation(c.site_adjectives)}\\s+){0,3}`;
  const sites = alternation(c.site_words);
  const notOutput = '(?!\\s*(?:per\\b|a day|a month|a year|daily|monthly|annually|sold|produced|/))';
  const locations = all(`\\b(\\d+|${NUMBER_WORDS.join('|')})\\s*\\+?\\s+${siteAdj}${sites}\\b${notOutput}`)
    .map((x) => (/^\d+$/.test(x) ? Number(x) : NUMBER_WORDS.indexOf(x) + 2))
    .filter((n) => n <= c.max_plausible_locations);
  return {
    employees: employees.length ? Math.max(...employees) : null,
    locations: locations.length ? Math.max(...locations) : null,
    several: new RegExp(`\\b${alternation(c.several_words)}\\s+${siteAdj}${sites}\\b`).test(text),
  };
}

function scoreSize(value, c) {
  if (!known(value)) return part('size', c.unknown_points, 'unknown');
  const { employees: e, locations: l, several } = parseSize(value, c);
  const manySites = several || (l !== null && l >= c.min_locations);
  if (e !== null && e > c.large_above) return part('size', c.low_points, `very large: ${e} people`);
  if (e !== null && e >= c.min_employees && e <= c.max_employees) return part('size', c.full_points, `${e} people`);
  if (manySites) return part('size', c.full_points, l !== null && l >= c.min_locations ? `${l} locations` : 'several locations');
  if (e !== null && e < c.tiny_below) return part('size', c.low_points, `very small: ${e} people`);
  if (e !== null) return part('size', c.unknown_points, `borderline: ${e} people`);
  return part('size', c.unknown_points, 'unknown: no headcount or site count stated');
}

function scoreContact(row, c) {
  if (known(row.contact_email)) return part('contact', c.email_points, 'business email');
  if (known(row.contact_phone)) return part('contact', c.phone_points, 'phone only');
  return part('contact', c.none_points, 'none');
}

// All or nothing: each fact the score relies on needs its quote and page URL in the evidence column.
function scoreEvidence(row, c) {
  const contact = known(row.contact_email) ? 'contact_email' : 'contact_phone';
  const used = ['is_manufacturer', 'location_found', 'products', 'size_signal', contact].filter((f) => known(row[f]));
  const evidence = known(row.evidence);
  const missing = used.filter((f) => !new RegExp(`(^|\\| )${f}: "[\\s\\S]*?" \\(https?://\\S+\\)`).test(evidence));
  if (!known(row.source_pages)) return part('evidence', 0, 'no source pages');
  if (missing.length) return part('evidence', 0, `missing for: ${missing.join(', ')}`);
  return part('evidence', c.points, '');
}

function tierFor(score, tiers) {
  if (score >= tiers.hot_min) return 'Hot';
  return score >= tiers.warm_min ? 'Warm' : 'Cold';
}

// Returns { score, tier, score_reasons }. score is '' when the gate fails.
function scoreLead(row, config) {
  const failed = ['is_company_website', 'is_manufacturer']
    .filter((f) => !isTrue(row[f]))
    .map((f) => `${f} is ${known(row[f]).toLowerCase() || 'unknown'}`);
  if (failed.length) return { score: '', tier: NOT_A_LEAD, score_reasons: `not scored: ${failed.join(', ')}` };
  const parts = [
    scoreLocation(row.location_found, config.location),
    scoreProducts(row.products, config.products),
    scoreSize(row.size_signal, config.size),
    scoreContact(row, config.contact),
    scoreEvidence(row, config.evidence),
  ];
  const score = parts.reduce((sum, p) => sum + p.points, 0);
  const reasons = parts.map((p) => `${p.name} ${p.points}${p.note ? ` (${p.note})` : ''}`).join('; ');
  return { score, tier: tierFor(score, config.tiers), score_reasons: reasons };
}

// Enriched rows to score: all of them when rescoreAll, otherwise only those with an empty scored_at.
// One per domain, because rows are written back by domain.
function pickRowsToScore(rows, rescoreAll) {
  const seen = new Set();
  return (rows || []).filter((r) => {
    const domain = known(r && r.domain);
    if (!domain || !String(r.enriched_at || '').trim() || seen.has(domain)) return false;
    seen.add(domain);
    return rescoreAll || !String(r.scored_at || '').trim();
  });
}

// Sheet row: the domain to match on plus the score columns.
function toScoreRow(row, config, now) {
  return { domain: row.domain, ...scoreLead(row, config), scored_at: now };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SCORE_COLUMNS, NOT_A_LEAD, parseSize, tierFor, scoreLead, pickRowsToScore, toScoreRow };
}
