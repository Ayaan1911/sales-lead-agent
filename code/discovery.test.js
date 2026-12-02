// Run: node --test code/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const d = require('./discovery.js');

const NOW = '2026-12-02T10:00:00.000Z';
const run = (results, over = {}) =>
  d.processResults({
    responses: [{ results }], existingRows: [], industry: 'Steel', city: 'Nagpur', maxCompanies: 20, now: NOW, ...over,
  });
const hit = (url, title = 'x', content = 'text', score = 0.5) => ({ url, title, content, score });

// Sample shaped like a real Tavily /search response.
const SAMPLE = [
  hit('https://www.shreesteel.in/about-us', 'Shree Steel Pvt Ltd | Steel fabrication, Nagpur', 'Fabricators in MIDC Hingna.\n  Est. 1998', 0.9),
  hit('https://shreesteel.in/products', 'Products - Shree Steel', 'Duplicate of the first domain', 0.8),
  hit('https://www.indiamart.com/proddetail/steel-123.html', 'Steel pipes', 'marketplace', 0.85),
  hit('https://dir.justdial.com/Nagpur/Steel', 'Top 10 steel companies in Nagpur', 'directory', 0.7),
  hit('https://www.linkedin.com/company/acme', 'Acme | LinkedIn', 'social', 0.6),
  hit('https://en.wikipedia.org/wiki/Nagpur', 'Nagpur - Wikipedia', 'wiki', 0.4),
  hit('https://www.nagpurmetro.gov.in/tender.pdf', 'Tender', 'gov', 0.3),
  hit('https://www.timesofindia.com/city/nagpur/steel-plant', 'Steel plant expands', 'news', 0.5),
  hit('https://www.abcengineering.co.in/', 'Home', 'Engineering works', 0.55),
  hit('https://acme-careers.com/jobs/welder', 'Welder wanted', 'job', 0.2),
  hit('not a url', 'bad', 'bad', 0.1),
];

// Full Tavily /search response shape (basic depth), as returned in n8n: one item per query.
const tavilyResponse = (query, results) => ({
  query, follow_up_questions: null, answer: null, images: [],
  results: results.map((r, i) => ({ raw_content: null, id: `6a2f6c-0${i}`, ...r })),
  response_time: 1.2, request_id: 'req-123',
});
const REALISTIC = [
  tavilyResponse('auto components manufacturers in Nagpur', [
    { url: 'https://www.swadeshigears.com/nagpur/automobile-components.html', title: 'Automobile Components Manufacturer in Nagpur - Swadeshi Gears', content: 'Swadeshi Gears is an experienced Automobile Components manufacturer serving Nagpur, based in India since 1996.', score: 0.805 },
    { url: 'https://www.autoparts-nagpur.in/brochure/catalogue.pdf', title: 'Catalogue', content: 'Product catalogue', score: 0.7 },
    { url: 'https://www.indiamart.com/nagpur/auto-component-manufacturers/', title: 'Auto Component Manufacturers in Nagpur', content: 'IndiaMART directory', score: 0.6 },
  ]),
  tavilyResponse('auto components manufacturing company Nagpur India official website', [
    { url: 'http://precisionforge.co.in/products/forgings', title: 'Forgings | Precision Forge Industries', content: 'Closed die forgings for automotive.', score: 0.75 },
    { url: 'https://swadeshigears.com/contact', title: 'Contact', content: 'Contact us', score: 0.5 },
    { url: 'https://dir.justdial.com/Nagpur/Auto-Components', title: 'Top 10 Auto Components in Nagpur', content: 'directory', score: 0.4 },
  ]),
];

test('realistic Tavily response: www, path, pdf, directory (the n8n bug: all were invalid_url)', () => {
  const { rows, stats } = d.processResults({
    responses: REALISTIC, existingRows: [{}], industry: 'auto components', city: 'Nagpur', maxCompanies: 10, now: NOW,
  });
  assert.equal(stats.invalid_url, 0);
  assert.equal(stats.raw_results, 6);
  assert.deepEqual(rows.map((r) => r.domain), ['swadeshigears.com', 'precisionforge.co.in']);
  assert.equal(rows[0].website, 'https://www.swadeshigears.com');
  assert.equal(rows[0].company_name, 'Swadeshi Gears');
  assert.equal(rows[1].company_name, 'Precision Forge Industries');
  assert.equal(stats.non_company, 1); // pdf
  assert.equal(stats.excluded_domain, 2); // indiamart, justdial
  assert.equal(stats.duplicate_in_run, 1); // swadeshigears.com/contact
});

test('runs in a bare sandbox with no URL class (n8n Code node has none)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'discovery.js'), 'utf8').split('if (typeof module')[0];
  const ctx = vm.createContext({ input: JSON.stringify(REALISTIC) });
  const probe = vm.runInContext('typeof URL + "," + typeof URLSearchParams', ctx);
  assert.equal(probe, 'undefined,undefined');
  const out = JSON.parse(vm.runInContext(
    `${src}\nJSON.stringify(processResults({ responses: JSON.parse(input), existingRows: [], industry: 'a', city: 'b', maxCompanies: 10, now: 'n' }))`,
    ctx,
  ));
  assert.equal(out.stats.invalid_url, 0);
  assert.equal(out.rows.length, 2);
});

test('parseUrl: schemes, ports, userinfo, junk', () => {
  assert.deepEqual(d.parseUrl('HTTPS://User:pw@WWW.Acme.IN:443/a/b?q=1#f'), { host: 'www.acme.in', path: '/a/b', origin: 'https://www.acme.in' });
  assert.equal(d.parseUrl('http://acme.in:8080').origin, 'http://acme.in:8080');
  assert.equal(d.parseUrl('acme.in:8080/x').origin, 'https://acme.in:8080');
  for (const bad of ['', 'ftp://acme.in', 'mailto:a@acme.in', 'javascript:void(0)', 'http://localhost', 'http://10.0.0.1/x', 'http://[::1]/', 'not a url', 'http://-bad-.com']) {
    assert.equal(d.parseUrl(bad), null, bad);
  }
});

test('rootDomain: www, subdomain, two-label suffix, ports, bare host', () => {
  assert.equal(d.rootDomain('https://www.Example.com/a?b=1'), 'example.com');
  assert.equal(d.rootDomain('https://shop.acme.co.in:8080/x'), 'acme.co.in');
  assert.equal(d.rootDomain('acme.in'), 'acme.in');
  assert.equal(d.rootDomain('not a url'), '');
  assert.equal(d.rootDomain(''), '');
  assert.equal(d.rootDomain(undefined), '');
});

test('sample response: keeps only company sites, counts every drop', () => {
  const { rows, stats } = run(SAMPLE);
  assert.deepEqual(rows.map((r) => r.domain), ['shreesteel.in', 'abcengineering.co.in']);
  assert.equal(stats.raw_results, 11);
  assert.equal(stats.excluded_domain, 5); // indiamart, justdial, linkedin, wikipedia, timesofindia
  assert.equal(stats.non_company, 2); // gov.in pdf, /jobs/ page on a company-like domain
  assert.equal(stats.invalid_url, 1);
  assert.equal(stats.duplicate_in_run, 1);
  assert.equal(stats.added, 2);
  const s = stats;
  assert.equal(s.raw_results, s.invalid_url + s.excluded_domain + s.non_company + s.duplicate_in_run + s.already_in_sheet + s.over_limit + s.added);
});

test('row fields come only from the result; unknown when not shown', () => {
  const { rows } = run(SAMPLE);
  assert.deepEqual(rows[0], {
    found_at: NOW,
    company_name: 'Shree Steel Pvt Ltd',
    website: 'https://www.shreesteel.in',
    domain: 'shreesteel.in',
    searched_industry: 'Steel',
    searched_city: 'Nagpur',
    source_url: 'https://www.shreesteel.in/about-us',
    snippet: 'Fabricators in MIDC Hingna. Est. 1998',
  });
  assert.equal(rows[1].company_name, 'unknown'); // title "Home" does not show the name
  const empty = run([hit('https://abcfab.com/', 'Welcome', '')]).rows[0];
  assert.equal(empty.snippet, 'unknown');
});

test('row keys match the sheet columns, in order', () => {
  assert.deepEqual(Object.keys(run(SAMPLE).rows[0]), d.SHEET_COLUMNS);
});

test('de-duplicates against domains already in the Sheet, incl. website-only rows', () => {
  const existingRows = [{ domain: 'shreesteel.in' }, { website: 'https://www.abcengineering.co.in' }];
  const { rows, stats } = run(SAMPLE, { existingRows });
  assert.equal(rows.length, 0);
  assert.equal(stats.already_in_sheet, 2);
});

test('works when the Sheet has only a header row (no items or one empty item)', () => {
  assert.equal(run(SAMPLE, { existingRows: [] }).rows.length, 2);
  assert.equal(run(SAMPLE, { existingRows: [{}] }).rows.length, 2);
  assert.equal(run(SAMPLE, { existingRows: undefined }).rows.length, 2);
});

test('de-duplicates across several searches in one run', () => {
  const r = d.processResults({
    responses: [{ results: [hit('https://abcfab.com/a')] }, { results: [hit('https://www.abcfab.com/b')] }],
    existingRows: [], industry: 'Steel', city: 'Nagpur', maxCompanies: 20, now: NOW,
  });
  assert.equal(r.rows.length, 1);
  assert.equal(r.stats.duplicate_in_run, 1);
});

test('limit: default 20, max 30, keeps best scores', () => {
  assert.equal(d.clampCount(undefined), 20);
  assert.equal(d.clampCount(''), 20);
  assert.equal(d.clampCount(0), 20);
  assert.equal(d.clampCount(500), 30);
  assert.equal(d.clampCount('7'), 7);
  const many = Array.from({ length: 10 }, (_, i) => hit(`https://company${i}x.com/`, 'x', 'c', i / 10));
  const { rows, stats } = run(many, { maxCompanies: 3 });
  assert.deepEqual(rows.map((r) => r.domain), ['company9x.com', 'company8x.com', 'company7x.com']);
  assert.equal(stats.over_limit, 7);
});

test('a failed search is counted; the others still count', () => {
  const r = d.processResults({
    responses: [{ error: { message: 'boom' } }, { results: [hit('https://abcfab.com/')] }],
    existingRows: [], industry: 'a', city: 'b', maxCompanies: 5, now: NOW,
  });
  assert.equal(r.stats.failed_searches, 1);
  assert.equal(r.rows.length, 1);
});

test('queries: at most 3, require industry and city', () => {
  const q = d.buildQueries('  steel  fabrication ', 'Raipur');
  assert.equal(q.length, 3);
  assert.ok(q.every((s) => s.includes('steel fabrication') && s.includes('Raipur')));
  assert.throws(() => d.buildQueries('', 'Raipur'));
  assert.throws(() => d.buildQueries('steel', '  '));
});

test('queries favour small/mid manufacturers; area is city-specific, generic otherwise', () => {
  assert.deepEqual(d.buildQueries('auto components', 'Nagpur'), [
    'auto components manufacturer Nagpur MSME',
    'auto components manufacturing company Nagpur Hingna MIDC',
    'auto components private limited Nagpur factory',
  ]);
  assert.ok(d.buildQueries('steel', 'Raipur-Bhilai')[1].includes('Siltara')); // first known area wins
  assert.equal(d.buildQueries('steel', 'Pune')[1], 'steel manufacturing company Pune industrial area');
});

test('document hosts, consultancies and large corporations are excluded, subdomains too', () => {
  const urls = [
    'https://www.scribd.com/document/123/Nagpur-auto-report', 'https://www.dezshira.com/en/nagpur',
    'https://www.india-briefing.com/news/x', 'https://www.mordorintelligence.com/industry-reports/auto',
    'https://www.mahindra.com/', 'https://auto.mahindra.com/nagpur', 'https://www.tataautocomp.com/',
    'https://www.sonacomstar.com/', 'https://www.unominda.com/', 'https://www.autoliv.com/',
    'https://www.tatasteel.com/', 'https://www.hul.co.in/', 'https://www.larsentoubro.com/',
  ];
  const { rows, stats } = run(urls.map((u) => hit(u)));
  assert.equal(rows.length, 0);
  assert.equal(stats.excluded_domain, urls.length);
  // a small company is not caught by accident
  assert.equal(run([hit('https://www.hinganaautocomp.in/', 'Hingna Auto Comp')]).rows.length, 1);
});

test('company-info, forum and report sites from the Phase 2 test run are excluded', () => {
  const doms = ['tracxn.com', 'rocketreach.co', 'mycorporateinfo.com', 'iadv.io', 'valuepickr.com',
    'skyscrapercity.com', 'realestateindia.com', 'msmeindustries.com', 'via-india.com',
    'industry-report.net', 'dvconsulting.co.in', 'tavily.com'];
  const { rows, stats } = run(doms.flatMap((x) => [hit(`https://www.${x}/a`), hit(`https://sub.${x}/b`)]));
  assert.equal(rows.length, 0);
  assert.equal(stats.excluded_domain, doms.length * 2);
  assert.ok(d.buildTavilyBody('q').exclude_domains.includes('tracxn.com')); // also blocked at Tavily
});

test('forum./gst. and similar subdomains are non-company pages; www and real subdomains are not', () => {
  for (const u of ['https://forum.acmeauto.in/t/1', 'https://gst.acmeauto.in/', 'https://www.forum.acmeauto.in/',
    'https://blog.acmeauto.in/', 'https://jobs.acmeauto.in/x']) {
    const { rows, stats } = run([hit(u)]);
    assert.equal(rows.length, 0, u);
    assert.equal(stats.non_company, 1, u);
  }
  for (const u of ['https://www.acmeauto.in/', 'https://plant2.acmeauto.in/', 'https://acmeauto.in/forum-gears']) {
    assert.equal(run([hit(u)]).rows.length, 1, u); // incl. "forum" only in the path, not a subdomain
  }
});

test('exclusion list has no duplicates and is all lowercase root domains', () => {
  assert.equal(new Set(d.EXCLUDED_DOMAINS).size, d.EXCLUDED_DOMAINS.length);
  for (const x of d.EXCLUDED_DOMAINS) assert.equal(d.rootDomain(x), x, x);
});

test('Tavily body is basic depth and excludes directories', () => {
  const b = d.buildTavilyBody('q');
  assert.equal(b.search_depth, 'basic');
  for (const x of ['indiamart.com', 'justdial.com', 'tradeindia.com', 'linkedin.com', 'wikipedia.org']) {
    assert.ok(b.exclude_domains.includes(x), x);
  }
  assert.ok(b.exclude_domains.length <= 150); // Tavily limit
});
