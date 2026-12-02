// Discovery logic: query building, domain normalisation, filtering, de-duplication.
// Pure functions, no n8n globals. code/build-discovery.js pastes this file into the
// workflow's Code nodes, so the workflow and the tests run the same code.

const SHEET_COLUMNS = ['found_at', 'company_name', 'website', 'domain', 'searched_industry', 'searched_city', 'source_url', 'snippet'];
const DEFAULT_COMPANIES = 20;
const MAX_COMPANIES = 30;
const SNIPPET_MAX = 300;

// Excluded root domains, in four groups. All are filtered in code; the first TAVILY_EXCLUDE_MAX
// are also sent to Tavily as exclude_domains (its limit is 150), so keep the most useful first.

// Directories, marketplaces, job boards, social media, news, Wikipedia, blog hosts.
const DIRECTORY_MEDIA_DOMAINS = [
  'indiamart.com', 'justdial.com', 'tradeindia.com', 'exportersindia.com', 'sulekha.com',
  'alibaba.com', 'made-in-china.com', 'amazon.in', 'amazon.com', 'flipkart.com',
  'ec21.com', 'globalsources.com', 'thomasnet.com', 'yellowpages.com', 'yellowpages.in',
  'mapquest.com', 'tripadvisor.in', 'tripadvisor.com', 'zaubacorp.com', 'tofler.in',
  'indiafilings.com', 'thecompanycheck.com', 'dnb.com', 'zoominfo.com', 'crunchbase.com',
  'glassdoor.co.in', 'glassdoor.com', 'ambitionbox.com', 'naukri.com', 'indeed.com',
  'monsterindia.com', 'shine.com', 'foundit.in', 'timesjobs.com', 'linkedin.com',
  'facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'youtube.com', 'pinterest.com',
  'reddit.com', 'quora.com', 'medium.com', 'wikipedia.org', 'wikimedia.org',
  'timesofindia.com', 'indiatimes.com', 'hindustantimes.com', 'thehindu.com',
  'economictimes.com', 'business-standard.com', 'livemint.com', 'ndtv.com',
  'moneycontrol.com', 'deccanherald.com', 'financialexpress.com', 'lokmat.com',
  'wordpress.com', 'blogspot.com', 'wixsite.com', 'business.site', 'weebly.com',
];

// Document hosts, consultancies, market-research and business-advice sites: they write about
// companies but are not companies we sell to.
const DOCUMENT_CONSULTING_DOMAINS = [
  'scribd.com', 'slideshare.net', 'pdfcoffee.com', 'studylib.net', 'yumpu.com', 'issuu.com',
  'docplayer.net', 'academia.edu', 'researchgate.net', 'coursehero.com', 'calameo.com', 'pdfdrive.com',
  'dezshira.com', 'india-briefing.com', 'grantthornton.in', 'kpmg.com', 'deloitte.com', 'pwc.in',
  'pwc.com', 'ey.com', 'mckinsey.com', 'bcg.com', 'kearney.com', 'ibef.org', 'makeinindia.com',
  'mordorintelligence.com', 'grandviewresearch.com', 'marketsandmarkets.com', 'ibisworld.com',
  'statista.com', 'imarcgroup.com', 'researchandmarkets.com', 'fortunebusinessinsights.com',
  'cleartax.in', 'vakilsearch.com', 'taxguru.in', 'caclubindia.com',
  // company-info / lead databases, forums, real-estate and report sites seen in test runs
  'tracxn.com', 'rocketreach.co', 'mycorporateinfo.com', 'iadv.io', 'valuepickr.com',
  'skyscrapercity.com', 'realestateindia.com', 'msmeindustries.com', 'via-india.com',
  'industry-report.net', 'dvconsulting.co.in', 'tavily.com',
];

// Subdomains that mark a page as a forum, listing or content page, whatever the root domain.
const NON_COMPANY_SUBDOMAINS = new Set([
  'forum', 'forums', 'gst', 'blog', 'blogs', 'news', 'jobs', 'careers', 'community', 'wiki',
  'discuss', 'answers', 'dir', 'directory',
]);

// Well-known large corporations and multinationals (auto, steel, FMCG, engineering).
// FIRST-PASS FILTER ONLY: it is a short, incomplete list that just saves Sheet rows and Tavily
// result slots. Company size is scored properly in Phase 4, which must not rely on this list.
const LARGE_CORPORATION_DOMAINS = [
  // auto and auto components
  'mahindra.com', 'tatamotors.com', 'tata.com', 'tataautocomp.com', 'sonacomstar.com', 'unominda.com',
  'mindacorporation.com', 'autoliv.com', 'bosch.com', 'bosch.in', 'denso.com', 'continental.com',
  'zf.com', 'valeo.com', 'magna.com', 'aptiv.com', 'lear.com', 'forvia.com', 'schaeffler.com',
  'mahle.com', 'marelli.com', 'hyundai.com', 'marutisuzuki.com', 'bajajauto.com', 'heromotocorp.com',
  'tvsmotor.com', 'ashokleyland.com', 'eicher.in', 'toyota.com', 'honda.com', 'ford.com',
  'bharatforge.com', 'motherson.com', 'samvardhan-motherson.com', 'exideindustries.com', 'amararaja.com',
  // steel and metals
  'tatasteel.com', 'jsw.in', 'jindalsteelpower.com', 'sail.co.in', 'arcelormittal.com', 'vedantalimited.com',
  'hindalco.com', 'nalcoindia.com',
  // FMCG
  'hul.co.in', 'hindustanunilever.com', 'unilever.com', 'itcportal.com', 'nestle.in', 'nestle.com',
  'britannia.co.in', 'dabur.com', 'godrejcp.com', 'marico.com', 'colgate.com', 'pg.com', 'pepsico.com',
  'coca-colacompany.com', 'amul.com', 'parleproducts.com',
  // engineering and electricals
  'larsentoubro.com', 'siemens.com', 'abb.com', 'bhel.com', 'cummins.com', 'thermaxglobal.com',
  'kirloskarbrothers.com', 'godrej.com', 'havells.com', 'crompton.co.in', 'schneider-electric.com',
  'ge.com', 'honeywell.com', 'tatapower.com', 'bharatelectronics.com',
];

const EXCLUDED_DOMAINS = [
  ...new Set([...DIRECTORY_MEDIA_DOMAINS, ...DOCUMENT_CONSULTING_DOMAINS, ...LARGE_CORPORATION_DOMAINS]),
];
const TAVILY_EXCLUDE_MAX = 150;

// Two-label public suffixes we expect for Indian company sites. ponytail: short list, not
// the full public suffix list; add entries (or use a PSL package) if a domain splits wrong.
const SECOND_LEVEL_SUFFIXES = new Set([
  'co.in', 'com.in', 'net.in', 'org.in', 'firm.in', 'ind.in', 'gen.in',
  'gov.in', 'nic.in', 'ac.in', 'edu.in', 'res.in', 'co.uk', 'org.uk', 'com.au', 'co.nz', 'co.za',
]);

const NON_COMPANY_SUFFIXES = new Set(['gov.in', 'nic.in', 'ac.in', 'edu.in', 'res.in']);
const NON_COMPANY_TLDS = new Set(['gov', 'edu', 'mil']);
const NON_COMPANY_PATH = /\/(blog|news|jobs?|careers?|vacanc\w*|article|articles|directory|category|categories|tag|tags|listing|listings|classifieds)(\/|$)/i;
const NON_COMPANY_FILE = /\.(pdf|docx?|xlsx?|pptx?|zip)(\?|#|$)/i;
const NON_COMPANY_DOMAIN_WORDS = /(directory|yellowpages|bizlist|classified|jobs?portal)/i;
const LISTICLE_TITLE = /^\s*(top|best)\s+\d+|\b\d+\s+(best|top)\b|\blist of\b|\bdirectory\b|\bjob openings?\b|\bvacanc/i;

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function cleanText(value, maxLen) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return maxLen ? s.slice(0, maxLen) : s;
}

function clampCount(value) {
  const n = Math.floor(toNumber(value));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_COMPANIES;
  return Math.min(n, MAX_COMPANIES);
}

// Manual http(s) URL parser. n8n's Code-node sandbox has no URL class, so never use it here.
// Returns { host, path, origin } or null. Bare hosts ("acme.in/x") are read as https.
function parseUrl(input) {
  const raw = cleanText(input);
  const m = /^(?:(https?):\/\/)?([^\/?#\s]+)([^?#\s]*)/i.exec(raw);
  if (!m || (!m[1] && /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^\/?#:]+:\d+/.test(raw))) return null;
  const scheme = (m[1] || 'https').toLowerCase();
  const authority = m[2].slice(m[2].lastIndexOf('@') + 1); // drop user:pass@
  const hp = /^([^:]+)(?::(\d+))?$/.exec(authority);
  if (!hp) return null; // also rejects IPv6 literals
  const host = hp[1].toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  const validLabels = labels.every((l) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l));
  if (labels.length < 2 || !validLabels || !/[a-z]/.test(labels[labels.length - 1])) return null;
  const defaultPort = scheme === 'https' ? '443' : '80';
  const port = hp[2] && hp[2] !== defaultPort ? ':' + hp[2] : '';
  return { host, path: m[3] || '/', origin: `${scheme}://${host}${port}` };
}

// Returns the root domain (lowercase, no www) of a URL or bare host, or '' if invalid.
function rootDomain(input) {
  const parsed = parseUrl(input);
  if (!parsed) return '';
  const labels = parsed.host.split('.');
  const last2 = labels.slice(-2).join('.');
  return labels.slice(SECOND_LEVEL_SUFFIXES.has(last2) ? -3 : -2).join('.');
}

function isExcludedDomain(domain) {
  return EXCLUDED_DOMAINS.includes(domain);
}

// True when the result is clearly not a company's own site/page.
function isNonCompany(result, domain) {
  const url = cleanText(result.url);
  const tld = domain.split('.').pop();
  if (NON_COMPANY_SUFFIXES.has(domain.split('.').slice(-2).join('.')) || NON_COMPANY_TLDS.has(tld)) return true;
  if (NON_COMPANY_DOMAIN_WORDS.test(domain)) return true;
  if (NON_COMPANY_FILE.test(url)) return true;
  const parsed = parseUrl(url);
  if (!parsed || NON_COMPANY_PATH.test(parsed.path)) return true;
  const sub = parsed.host.slice(0, Math.max(0, parsed.host.length - domain.length - 1));
  if (sub && sub.split('.').some((label) => NON_COMPANY_SUBDOMAINS.has(label))) return true;
  return LISTICLE_TITLE.test(cleanText(result.title));
}

// Company name only if the result's title shows it AND it matches the domain; else 'unknown'.
// e.g. "Shree Steel Pvt Ltd | Nagpur" on shreesteel.in -> "Shree Steel Pvt Ltd".
function companyName(title, domain) {
  const label = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  if (label.length < 3) return 'unknown';
  const segments = cleanText(title).split(/\s+[|\-–—:·»]\s+|\s*\|\s*/);
  const hit = segments.find((s) => s.length > 1 && s.length <= 80 && s.toLowerCase().replace(/[^a-z0-9]/g, '').includes(label));
  return hit ? hit.trim() : 'unknown';
}

// Known industrial areas, matched on the lowercase city text. Other cities fall back to a
// generic phrase, so the logic works for any city. Add entries as new target cities appear.
const INDUSTRIAL_AREAS = [
  ['nagpur', 'Hingna MIDC'],
  ['raipur', 'Siltara industrial area'],
  ['bhilai', 'Bhilai industrial area'],
];

// Three queries at most, worded to favour small and mid-size manufacturers over large groups.
function buildQueries(industry, city) {
  const i = cleanText(industry, 100);
  const c = cleanText(city, 100);
  if (!i || !c) throw new Error('Industry and city are required.');
  const known = INDUSTRIAL_AREAS.find(([name]) => c.toLowerCase().includes(name));
  const area = known ? known[1] : 'industrial area';
  return [
    `${i} manufacturer ${c} MSME`,
    `${i} manufacturing company ${c} ${area}`,
    `${i} private limited ${c} factory`,
  ];
}

// Tavily request body for one query. basic depth only.
function buildTavilyBody(query) {
  return {
    query,
    search_depth: 'basic',
    max_results: 15,
    include_answer: false,
    include_raw_content: false,
    exclude_domains: EXCLUDED_DOMAINS.slice(0, TAVILY_EXCLUDE_MAX),
  };
}

// responses: array of Tavily responses ({results:[...]}); a response without `results` counts as a failed search.
// existingRows: rows read from the Sheet (may be empty or contain blank items).
function processResults({ responses, existingRows, industry, city, maxCompanies, now }) {
  const stats = {
    searches: responses.length, failed_searches: 0, raw_results: 0, invalid_url: 0,
    excluded_domain: 0, non_company: 0, duplicate_in_run: 0, already_in_sheet: 0, over_limit: 0, added: 0,
  };
  const limit = clampCount(maxCompanies);
  const known = new Set(
    (existingRows || [])
      .map((r) => rootDomain((r && (r.domain || r.website)) || ''))
      .filter(Boolean),
  );
  const seen = new Set();
  const rows = [];

  const all = [];
  responses.forEach((resp) => {
    if (!resp || !Array.isArray(resp.results)) { stats.failed_searches += 1; return; }
    resp.results.forEach((r) => all.push(r));
  });
  stats.raw_results = all.length;
  // Best Tavily score first so the limit keeps the strongest matches. Array.sort is stable.
  all.sort((a, b) => (toNumber(b.score) || 0) - (toNumber(a.score) || 0));

  all.forEach((r) => {
    const domain = rootDomain(r.url);
    if (!domain) { stats.invalid_url += 1; return; }
    if (isExcludedDomain(domain)) { stats.excluded_domain += 1; return; }
    if (isNonCompany(r, domain)) { stats.non_company += 1; return; }
    if (seen.has(domain)) { stats.duplicate_in_run += 1; return; }
    seen.add(domain);
    if (known.has(domain)) { stats.already_in_sheet += 1; return; }
    if (rows.length >= limit) { stats.over_limit += 1; return; }
    rows.push({
      found_at: now,
      company_name: companyName(r.title, domain),
      website: parseUrl(r.url).origin,
      domain,
      searched_industry: cleanText(industry, 100),
      searched_city: cleanText(city, 100),
      source_url: cleanText(r.url),
      snippet: cleanText(r.content, SNIPPET_MAX) || 'unknown',
    });
  });
  stats.added = rows.length;
  return { rows, stats };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SHEET_COLUMNS, EXCLUDED_DOMAINS, DEFAULT_COMPANIES, MAX_COMPANIES, clampCount, parseUrl, rootDomain, isExcludedDomain,
    isNonCompany, companyName, buildQueries, buildTavilyBody, processResults,
  };
}
