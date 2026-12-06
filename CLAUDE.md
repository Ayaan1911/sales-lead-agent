# Sales Lead Agent

An n8n workflow that takes a target customer profile from a form, finds companies with Tavily, reads their websites, extracts facts with an LLM (provider set in the workflow; Gemini now, DeepSeek later), scores each lead with a fixed weighted rubric, writes results to Google Sheets and saves Gmail drafts for Hot leads.

## Rules

1. Never commit or print API keys or secrets.
2. Credentials are entered by the user in the n8n UI. Never ask for them in chat or write them to files.
3. No LinkedIn scraping.
4. Never send emails. Only create Gmail drafts (`code/drafts.test.js` fails if any workflow gains a send operation).
5. Write `unknown` instead of guessing a fact.
6. Every extracted fact keeps its source URL.
7. The LLM extracts facts and writes text. Scoring is done in code, not by the LLM.
8. Never commit real sender details. They live only in the git-ignored `code/outreach-config.json` and the workflow imported into n8n; git gets placeholders.

## Layout

- `docker-compose.yml` runs n8n locally on 127.0.0.1:5678
- `workflows/` exported n8n workflow JSON (mounted at `/home/node/workflows`)
- `code/` tested logic, the build scripts that paste it into workflow Code nodes, `scoring-config.json` (rubric weights and lists) and `outreach-config.example.json` (copy to the git-ignored `outreach-config.json` for sender details)
- `code/evaluate.js` compares the system with hand labels (Sheet columns `my_is_manufacturer`, `my_tier`; run on a CSV download); `code/check-setup.js` checks Docker, n8n, files and that no secrets are tracked
- `docs/` target profile, outreach rules, evaluation, handover, demo script, narration, resume bullets

Tests: `node --test`. Before committing also run `node code/check-setup.js`.

## Phases

All done, released as `v1.0.0` (6 December 2026).

1. Foundation: repo, Docker, n8n running, docs. Done.
2. Discovery: form input, Tavily company search, new companies appended to the Google Sheet (`leads` tab). Done.
3. Enrichment: read websites, LLM fact extraction with source URLs. Done.
4. Scoring: fixed weighted rubric in code (no LLM), gated, Hot/Warm/Cold or Not a lead; adds scores to the existing Sheet rows. Done.
5. Email drafts: LLM-written Gmail drafts for Hot leads with a business email only; checked in code, recorded on the Sheet row. Done.
6. Testing and demo: evaluation against 19 hand labels (`docs/evaluation.md`), draft re-test, setup check, handover docs. Done.

Open: `docs/target-profile.md` is still awaiting the owner's approval. Do not tune `scoring-config.json` to the evaluation labels; any rubric change needs a new evaluation. Known limitations are in `docs/HANDOVER.md`.
