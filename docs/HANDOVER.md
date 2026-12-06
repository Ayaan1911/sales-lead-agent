# Handover

Status on 6 December 2026: all six phases are done and tagged `v1.0.0`. The system runs end to end on a local
n8n: form → Tavily discovery → website enrichment → rubric scoring in code → Gmail drafts for Hot leads.
Nothing is sent automatically.

## What is where

| Path | What |
|---|---|
| `README.md` | Setup from scratch, provider switch, common mistakes |
| `CLAUDE.md` | Project rules (no secrets, drafts only, scoring in code, `unknown` over guessing) |
| `docs/target-profile.md` | Target customer profile and rubric. **Still marked DRAFT: not yet approved.** |
| `docs/outreach.md` | Which rows get drafts, what the model sees, the checks, `draft_status` values |
| `docs/evaluation.md` | Measured results against 19 hand labels, every disagreement, draft re-test |
| `code/*.js` | Tested logic. `build-*.js` paste it into the workflow Code nodes |
| `code/scoring-config.json` | Every weight, threshold, place name and keyword of the rubric |
| `code/outreach-config.json` | Real sender details. Git-ignored; only the `.example` file is committed |
| `code/check-setup.js` | Readiness check: Docker, n8n, workflow and config files, no tracked secrets |
| `workflows/*.json` | Committed workflows with placeholders (Sheet ID, sender details) |

## Day-to-day use

1. `docker compose up -d`, open http://localhost:5678.
2. Discovery form → Enrichment → Scoring → Drafts (each run manually).
3. Read every Gmail draft against its Sheet row, edit, and send it yourself.

## Regular maintenance

- **Every 7 days**: Google sign-in expires (OAuth app in Testing mode). Reconnect `Google Sheets account` and
  `Gmail account` in n8n. To stop this, publish the OAuth app (needs Google verification for Gmail scopes).
- **Rubric changes**: edit `code/scoring-config.json`, run `node --test`, rebuild outside the repo,
  re-import, run Scoring with `rescore_all` = `true`. Then re-run the evaluation and update
  `docs/evaluation.md` with the new numbers.
- **Sender details change**: edit `code/outreach-config.json`, rebuild Drafts outside the repo, re-import.
- **Before every commit**: `node --test` and `node code/check-setup.js`.

## Known limitations

- **Hot is too easy to reach.** Contact (20) and evidence (10) are earned by nearly every real company site,
  unknown size still earns 8, and a long product list gets full product points. On the 7 labelled
  manufacturers the system agreed on tier for 3; all 4 disagreements were the system rating higher. The config
  was deliberately not tuned to the labels.
- **No logistics-specific signals.** The rubric checks location, products, size and contact. It does not look
  for anything that shows a need for warehousing (dispatch volume, distribution network, exports, new plant).
- **Google sign-in expires every 7 days** in Testing mode (see above).
- **Small sample.** The evaluation covers 19 labelled leads from one search (auto components, Nagpur). The
  labels were proposed by an AI from third-party sources and checked by a human, and were not blind.
- Discovery returns many non-company pages (10 of 20 in the sample: directories, forums, data sites). The gate
  removes them, at the cost of one LLM call each.
- Quote checks prove a page says something, not that the quote supports the claim. Draft checks are patterns,
  not proof: a person must read each draft.
- Size and location are read with simple text patterns (for example "more than 500 associates in 5 locations"
  gets full size points through the "two or more plants" rule).

## Open decisions for the owner

- Approve or change `docs/target-profile.md` (weights, tier limits, industries, size range, disqualifiers).
- Whether to add logistics-need signals and how to weigh them.
- Whether to tighten Hot (for example require a known size, or cap product points), then re-evaluate on a
  new, larger, blind-labelled sample.

## Loose ends

- Two temporary workflows made for the evaluation, `TMP eval read` and `TMP clear drafts`, are still in the
  local n8n. Delete them in the n8n UI.
- Three new test drafts (rows 6, 8, 11) are in Gmail Drafts. Delete or send them by hand.
