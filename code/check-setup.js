// Checks that this copy is ready to run. Run: node code/check-setup.js
// Prints PASS / WARN / FAIL per check and exits 1 if anything fails. Never prints a secret or sender value.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WORKFLOWS = ['setup-sheet', 'discovery', 'enrichment', 'scoring', 'drafts'];
const N8N_URL = 'http://127.0.0.1:5678/healthz';

// Key shapes for the services this project uses. Names only are ever reported.
const SECRET_PATTERNS = {
  'Google API key': /AIza[0-9A-Za-z_-]{35}/,
  'Google OAuth client secret': /GOCSPX-[0-9A-Za-z_-]{20,}/,
  'Google OAuth token': /ya29\.[0-9A-Za-z_-]{20,}/,
  'Tavily key': /tvly-[0-9A-Za-z_-]{20,}/,
  'OpenAI-style key (DeepSeek)': /\bsk-[0-9A-Za-z_-]{20,}/,
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'Bearer token': /Bearer [0-9A-Za-z._-]{30,}/,
};
// Files that must never be tracked (they are in .gitignore).
const FORBIDDEN_FILE = /(^|\/)(\.env(\.(?!example$)[^/]*)?|.*\.pem|.*\.key|credentials[^/]*\.json|client_secrets?[^/]*\.json|token\.json|database\.sqlite.*)$|^code\/outreach-config\.json$/;

const findSecrets = (text) => Object.keys(SECRET_PATTERNS).filter((name) => SECRET_PATTERNS[name].test(text));

const results = [];
const report = (status, what, detail = '') => results.push({ status, what, detail });
const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 }).toString();
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

function checkDocker() {
  try { run('docker', ['info', '--format', '{{.ServerVersion}}']); } catch { return report('FAIL', 'Docker', 'not installed or not running (start Docker Desktop)'); }
  try { run('docker', ['compose', 'version']); report('PASS', 'Docker and Docker Compose'); } catch { report('FAIL', 'Docker Compose', '"docker compose" is not available'); }
}

async function checkN8n() {
  try {
    const res = await fetch(N8N_URL, { signal: AbortSignal.timeout(5000) });
    report(res.ok ? 'PASS' : 'FAIL', 'n8n reachable', res.ok ? N8N_URL : `HTTP ${res.status}`);
  } catch {
    report('FAIL', 'n8n reachable', `no answer at ${N8N_URL} (run: docker compose up -d, then wait ~30 s)`);
  }
}

function checkWorkflows() {
  for (const name of WORKFLOWS) {
    const rel = `workflows/${name}.json`;
    try {
      const wf = readJson(rel);
      if (!Array.isArray(wf.nodes) || !wf.nodes.length) throw new Error('no nodes');
      if (wf.nodes.some((n) => /gmail/i.test(n.type) && n.parameters && n.parameters.operation === 'send')) throw new Error('has a Gmail send node');
      report('PASS', rel, `${wf.nodes.length} nodes`);
    } catch (e) {
      report('FAIL', rel, e.code === 'ENOENT' ? 'missing' : e.message);
    }
  }
}

function checkConfigs() {
  for (const rel of ['code/scoring-config.json', 'code/outreach-config.example.json']) {
    try { readJson(rel); report('PASS', rel); } catch (e) { report('FAIL', rel, e.code === 'ENOENT' ? 'missing' : 'not valid JSON'); }
  }
  const rel = 'code/outreach-config.json';
  if (!fs.existsSync(path.join(ROOT, rel))) return report('WARN', rel, 'missing; needed only for Gmail drafts (copy the example and fill it in)');
  try {
    const sender = readJson(rel).sender || {};
    const blank = Object.keys(sender).filter((k) => !String(sender[k]).trim() || /\[[^\]]*\]/.test(sender[k]));
    report(blank.length ? 'WARN' : 'PASS', rel, blank.length ? `still to fill in: ${blank.join(', ')}` : 'sender details filled in');
  } catch {
    report('FAIL', rel, 'not valid JSON');
  }
}

// Real sender values (if the local config exists), so they can be searched for in tracked files.
function senderValues() {
  try {
    return Object.values(readJson('code/outreach-config.json').sender || {}).map(String).filter((v) => v.length > 3 && !/\[[^\]]*\]/.test(v));
  } catch {
    return [];
  }
}

function checkTrackedFiles() {
  let files;
  // Tracked files plus new files that are not ignored: everything "git add ." would commit.
  try { files = run('git', ['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter(Boolean); } catch { return report('WARN', 'No secrets tracked', 'not a git checkout, skipped'); }
  const forbidden = files.filter((f) => FORBIDDEN_FILE.test(f));
  const sender = senderValues();
  const problems = [];
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    findSecrets(text).forEach((name) => problems.push(`${f}: looks like a ${name}`));
    if (sender.some((v) => text.includes(v))) problems.push(`${f}: contains a real sender detail`);
  }
  forbidden.forEach((f) => problems.push(`${f}: this file must not be tracked`));
  report(problems.length ? 'FAIL' : 'PASS', 'No secrets tracked', problems.length ? problems.join('; ') : `${files.length} files scanned${sender.length ? ', including for sender details' : ''}`);
}

async function main() {
  checkDocker();
  await checkN8n();
  checkWorkflows();
  checkConfigs();
  checkTrackedFiles();
  for (const r of results) console.log(`${r.status.padEnd(4)}  ${r.what}${r.detail ? ` - ${r.detail}` : ''}`);
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll required checks passed.');
  process.exitCode = failed ? 1 : 0;
}

if (require.main === module) main();
module.exports = { findSecrets, FORBIDDEN_FILE };
