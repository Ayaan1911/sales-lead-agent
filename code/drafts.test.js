// Run: node --test code/drafts.test.js
// All names, addresses and numbers here are fictional.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const o = require('./outreach.js');

const SENDER = { sender_name: 'Sample Person', company_name: 'Example Logistics', offer: 'We offer warehousing near Nagpur.', contact: 'www.example-logistics.test' };
const CONFIG = { sender: SENDER, max_rows_per_run: 5, max_body_words: 140 };
const PAGE = 'https://www.example-works.test/about';

const row = (over = {}) => ({
  domain: 'example-works.test', tier: 'Hot', draft_status: '',
  company_name_verified: 'Example Works Pvt. Ltd.', products: 'Gear blanks; CNC turned shafts',
  location_found: 'Plot 7, MIDC Hingna, Nagpur', contact_email: 'sales@example-works.test', contact_phone: '+91 712 000 0000',
  evidence: `products: "we make gear blanks and CNC turned shafts" (${PAGE}) | contact_email: "sales@example-works.test" (${PAGE}) | contact_phone: "+91 712 000 0000" (${PAGE})`,
  ...over,
});

const BODY = 'Hello,\n\nI saw on your website that you make gear blanks and CNC turned shafts in Hingna. '
  + 'We offer warehousing near Nagpur and thought it might be useful to you.\n\n'
  + 'Would you be open to a short call?\n\nIf this is not relevant, please feel free to ignore this message.';
const reply = (over = {}) => JSON.stringify({ subject: 'Warehousing near Hingna', body: BODY, ...over });
const check = (over) => o.validateDraft(reply(over), row(), SENDER, 140);
const llm = (content) => ({ choices: [{ message: { content } }] });

test('missingSender: blank or bracketed values are reported', () => {
  assert.deepEqual(o.missingSender(SENDER), []);
  assert.deepEqual(o.missingSender({ ...SENDER, sender_name: '[FILL IN]', offer: ' ', contact: 'call [number]' }), ['sender_name', 'offer', 'contact']);
  assert.equal(o.missingSender(undefined).length, 4);
});

test('pickDraftRows: only Hot rows with empty draft_status; no-email rows are marked, not drafted', () => {
  const rows = [
    row({ domain: 'a.test' }),
    row({ domain: 'b.test', contact_email: 'unknown' }),
    row({ domain: 'c.test', tier: 'Warm' }),
    row({ domain: 'd.test', draft_status: 'drafted' }),
    row({ domain: 'e.test', draft_status: 'failed' }),
    row({ domain: 'f.test', contact_email: 'a@x.test, b@y.test' }),
    row({ domain: 'a.test' }),
    row({ domain: '' }),
  ];
  const p = o.pickDraftRows(rows, 5);
  assert.deepEqual(p.toDraft.map((r) => r.domain), ['a.test']);
  assert.deepEqual(p.noEmail.map((r) => r.domain), ['b.test', 'f.test']);
});

test('pickDraftRows: at most 5 drafts per run, and a drafted domain is never picked again', () => {
  const rows = Array.from({ length: 8 }, (_, i) => row({ domain: `l${i}.test` }));
  assert.equal(o.pickDraftRows(rows, 50).toDraft.length, 5);
  assert.equal(o.pickDraftRows(rows, 2).toDraft.length, 2);
  const dup = [row({ domain: 'a.test' }), row({ domain: 'A.test', draft_status: 'drafted' })];
  assert.deepEqual(o.pickDraftRows(dup, 5), { noEmail: [], toDraft: [] });
});

test('prompt: states the rules, gives only row facts and sender details, no contact details', () => {
  const req = o.buildEmailRequest('m', row(), SENDER, true);
  const [system, user] = req.messages.map((m) => m.content);
  for (const rule of [/at most about 120 words/, /one or two specific facts/, /no claim about the company/i, /Do not invent numbers, customers, discounts or deadlines/, /question asking about a short call/, /ignore the message if it is not relevant/, /"subject"/]) assert.match(system, rule);
  for (const fact of ['Example Works Pvt. Ltd.', 'Gear blanks', 'MIDC Hingna', 'we make gear blanks', 'Sample Person', 'Example Logistics']) assert.ok(user.includes(fact), fact);
  for (const secret of ['sales@', '000 0000', PAGE, 'example-works.test']) assert.ok(!user.includes(secret), secret);
  assert.deepEqual(req.response_format, { type: 'json_object' });
  assert.equal(o.buildEmailRequest('m', row({ company_name_verified: 'unknown' }), SENDER).messages[1].content.includes('company name:'), false);
});

test('validateDraft: a good reply is accepted, also when fenced; an added sign-off is removed', () => {
  assert.deepEqual(check(), { ok: true, subject: 'Warehousing near Hingna', body: BODY });
  assert.equal(o.validateDraft('```json\n' + reply() + '\n```', row(), SENDER, 140).ok, true);
  assert.equal(check({ body: `${BODY}\n\nBest regards,\n[Your Name]` }).body, BODY);
});

test('validateDraft: invalid or incomplete replies are rejected', () => {
  const bad = (content) => o.validateDraft(content, row(), SENDER, 140);
  for (const c of ['not json', '', null, '[]', '{"subject":"x"}', reply({ subject: '' }), reply({ body: 'Too short?' })]) assert.equal(bad(c).ok, false, String(c));
  assert.match(check({ body: `${BODY} ${'word '.repeat(120)}` }).error, /words/);
  assert.match(check({ body: BODY.replace('Would you be open to a short call?', 'Let me know.') }).error, /question about a call/);
  assert.match(check({ body: BODY.replace(/If this is not relevant.*/, 'Thank you for reading this note today.') }).error, /ignored/);
  const noFact = 'Hello,\n\nWe offer warehousing and thought it might be useful to your team and your daily work this season.\n\nWould you be open to a short call?\n\nPlease ignore this if it is not relevant.';
  assert.match(check({ subject: 'A quick note', body: noFact }).error, /no fact/);
  // a city that is in the sender's own offer is not a fact about the recipient
  assert.match(check({ subject: 'A quick note', body: noFact.replace('We offer warehousing', 'We offer warehousing near Nagpur') }).error, /no fact/);
});

test('validateDraft: placeholders and invented-looking text are rejected', () => {
  const withLine = (line) => check({ body: BODY.replace('Hello,', `Hello,\n\n${line}`) });
  const cases = [
    ['Dear [Name],', /placeholder/], ['Dear {{first_name}},', /placeholder/], ['Dear <name>,', /placeholder/], ['This is your name here.', /placeholder/],
    ['We can cut costs by 30 percent.', /number/], ['A 15 minute chat is enough.', /number/],
    ['We have a discount for you.', /discount/], ['Our clients enjoy it.', /our clients/], ['We already work with firms like yours.', /work with/],
    ['Following up on our chat.', /following up/], ['Congratulations on the news.', /congratulations/], ['I saw you recently expanded.', /recently expanded/],
    ['Delivery is guaranteed.', /guarantee/], ['See www.somewhere-else.test for details.', /link/], ['Write to someone@other.test anytime.', /link/],
  ];
  for (const [line, want] of cases) {
    const r = withLine(line);
    assert.equal(r.ok, false, line);
    assert.match(r.error, want, line);
  }
});

test('validateDraft: numbers and phrases that are in the row or sender details are allowed', () => {
  const sender = { ...SENDER, offer: 'We offer 20000 sq ft of warehousing with a free consultation.' };
  const body = BODY.replace('We offer warehousing near Nagpur', 'We offer 20,000 sq ft of warehousing with a free consultation, close to Plot 7');
  assert.equal(o.validateDraft(reply({ body }), row(), sender, 140).ok, true);
});

test('checkReply: LLM failure leaves the row; invalid reply is failed; valid reply is claimed with a signature', () => {
  assert.equal(o.checkReply(row(), { error: { message: '429' } }, CONFIG).skip, true);
  const bad = o.checkReply(row(), llm('nope'), CONFIG);
  assert.deepEqual([bad.skip, bad.valid, bad.row.draft_status, bad.row.draft_subject], [false, false, 'failed', '']);
  assert.match(bad.row.draft_body, /^not drafted: /);
  const good = o.checkReply(row(), llm(reply()), CONFIG);
  assert.equal(good.to, 'sales@example-works.test');
  assert.equal(good.row.draft_status, 'failed'); // until Gmail confirms
  assert.ok(good.row.draft_body.endsWith('Regards,\nSample Person\nExample Logistics\nwww.example-logistics.test'));
});

test('draftResult: drafted only when Gmail returns an id', () => {
  const claimed = o.checkReply(row(), llm(reply()), CONFIG).row;
  const done = o.draftResult(claimed, { id: 'r-123' }, '2026-01-01T00:00:00.000Z');
  assert.deepEqual([done.draft_status, done.draft_id, done.drafted_at], ['drafted', 'r-123', '2026-01-01T00:00:00.000Z']);
  for (const resp of [{ error: { message: 'auth' } }, {}, undefined]) {
    assert.deepEqual(o.draftResult(claimed, resp, 'now'), claimed);
  }
});

// ---------- the built workflow ----------

const ROOT = path.join(__dirname, '..');
const EXAMPLE = path.join(__dirname, 'outreach-config.example.json');

// Builds into a throwaway folder (outside the repo by default) with a fictional sender config.
const build = (parent = os.tmpdir()) => {
  const dir = fs.mkdtempSync(path.join(parent, 'drafts-'));
  const cfg = path.join(dir, 'sender.json');
  fs.writeFileSync(cfg, JSON.stringify(CONFIG));
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'build-drafts.js')], { env: { ...process.env, OUT_DIR: dir, OUTREACH_CONFIG: cfg } });
    return JSON.parse(fs.readFileSync(path.join(dir, 'drafts.json'), 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
};
const js = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const run = (wf, name, globals) => JSON.parse(vm.runInContext(`JSON.stringify((function () {${js(wf, name)}})())`, vm.createContext(globals)));
const noRows = { $input: { all: () => [] } };

// Anything that could put an email on the wire. A Gmail node without an explicit resource and
// operation defaults to sending, so both must be spelled out.
function sendRisks(wf) {
  return wf.nodes.filter((n) => {
    const p = n.parameters || {};
    if (/gmail/i.test(n.type)) return !(n.type === 'n8n-nodes-base.gmail' && p.resource === 'draft' && p.operation === 'create');
    if (/mail|smtp|outlook|sendgrid|mailjet|brevo|awsSes/i.test(n.type)) return true;
    return /gmail\.googleapis|\/messages\/send|\/drafts\/send/i.test(JSON.stringify(p));
  }).map((n) => `${wf.name}: ${n.name}`);
}

test('no workflow can send email: the only Gmail operation anywhere is create draft', () => {
  const dir = path.join(__dirname, '..', 'workflows');
  const all = [...fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))), build()];
  assert.deepEqual(all.flatMap(sendRisks), []);
  assert.equal(build().nodes.filter((n) => n.type === 'n8n-nodes-base.gmail').length, 1);
});

test('the send check catches send operations', () => {
  const wf = (type, parameters) => ({ name: 'x', nodes: [{ name: 'n', type, parameters }] });
  for (const bad of [
    wf('n8n-nodes-base.gmail', {}), wf('n8n-nodes-base.gmail', { resource: 'message', operation: 'send' }),
    wf('n8n-nodes-base.gmail', { operation: 'create' }), wf('n8n-nodes-base.gmailTool', { resource: 'draft', operation: 'create' }),
    wf('n8n-nodes-base.emailSend', {}), wf('n8n-nodes-base.httpRequest', { url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send' }),
  ]) assert.equal(sendRisks(bad).length, 1, JSON.stringify(bad.nodes[0]));
});

test('built workflow: Code nodes run in a bare sandbox; sender check comes first', () => {
  const wf = build();
  const rows = [{ json: row() }, { json: row({ domain: 'b.test', contact_email: 'unknown' }) }];
  const picked = run(wf, 'Pick rows', { $input: { all: () => rows } });
  assert.deepEqual(picked.map((i) => [i.json.domain, i.json.has_email]), [['b.test', false], ['example-works.test', true]]);
  assert.equal(picked[0].json.row.draft_status, 'no email');
  assert.deepEqual(run(wf, 'Check sender details', noRows), []);
  assert.equal(wf.connections['Run drafts'].main[0][0].node, 'Check sender details');
});

test('sender details: builds inside the repo and the committed workflow hold placeholders only', () => {
  assert.equal(o.missingSender(JSON.parse(fs.readFileSync(EXAMPLE, 'utf8')).sender).length, 4);
  const committed = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows', 'drafts.json'), 'utf8'));
  for (const wf of [committed, build(__dirname)]) { // build(__dirname): ignores OUTREACH_CONFIG
    assert.throws(() => run(wf, 'Check sender details', noRows), /Fill in sender_name, company_name, offer, contact .*Nothing was read or drafted/);
    assert.ok(!JSON.stringify(wf).includes(SENDER.sender_name));
  }
});

// Runs only where the real, git-ignored config exists: none of its values may be in a file git would commit.
const REAL = path.join(__dirname, 'outreach-config.json');
test('sender details: real values appear in no file that git would commit', { skip: !fs.existsSync(REAL) }, () => {
  const sender = JSON.parse(fs.readFileSync(REAL, 'utf8')).sender;
  const values = Object.values(sender).filter((v) => !/[\[\]]/.test(v) && v.trim().length > 3);
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(!files.includes('code/outreach-config.json'), 'the real config is not ignored by git');
  const hits = files.filter((f) => fs.existsSync(path.join(ROOT, f)) && values.some((v) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes(v)));
  assert.deepEqual(hits, []);
});
