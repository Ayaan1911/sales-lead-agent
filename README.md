# sales-lead-agent

An n8n-based AI agent that finds and qualifies sales leads. A form takes a target customer profile, Tavily finds companies, their websites are read, an LLM extracts facts, code scores each lead, results go to Google Sheets, and Hot leads get Gmail drafts (never sent).

See `CLAUDE.md` for rules and phases, and `docs/target-profile.md` for the draft profile.

## Run n8n

Requires Docker.

```
docker compose up -d      # start, then open http://localhost:5678
docker compose down       # stop (data is kept in the n8n_data volume)
```

To delete all n8n data as well: `docker compose down -v`.

## Workflows

| File | Start | What it does |
|---|---|---|
| `workflows/setup-sheet.json` | manual, once | Creates the `leads` tab and the discovery headers |
| `workflows/discovery.json` | form | Finds companies with Tavily and appends new ones |
| `workflows/enrichment.json` | manual | Reads up to 10 rows with an empty `enriched_at`, fetches their website, extracts facts with an LLM, writes them to the same row |
| `workflows/scoring.json` | manual | Scores enriched rows with a fixed rubric in code (no LLM) and writes the score and tier to the same row |
| `workflows/drafts.json` | manual | Writes an email for up to 5 Hot leads with a business email and saves each as a Gmail **draft**; never sends |

The `leads` tab needs these headers after the discovery ones: from cell `I1`
`enriched_at, is_company_website, is_manufacturer, company_name_verified, products, location_found, size_signal, contact_email, contact_phone, evidence, source_pages`
from cell `T1`
`score, tier, score_reasons, scored_at`
and from cell `X1` (widen the tab to 28 columns first)
`draft_status, draft_id, drafted_at, draft_subject, draft_body`

n8n credentials (entered in the n8n UI only): `Google Sheets account` (Google Sheets OAuth2), `Gmail account` (Gmail OAuth2), `Tavily` and `LLM` (both Header Auth, name `Authorization`, value `Bearer <key>`).

The committed workflows contain `SPREADSHEET_ID_PLACEHOLDER`. After importing, pick your spreadsheet in each Google Sheets node, or build local copies outside the repo with the ID filled in:

```
$env:SPREADSHEET_ID = "<id>"; $env:OUT_DIR = "<folder outside the repo>"
node code/build-discovery.js; node code/build-enrichment.js; node code/build-scoring.js; node code/build-drafts.js
```

## LLM provider

The provider is set in the **LLM settings** node of the Enrichment and Drafts workflows (defaults in `code/llm-nodes.js`). It uses the OpenAI-compatible chat completions format.

| Value | Gemini (default) | DeepSeek |
|---|---|---|
| `base_url` | `https://generativelanguage.googleapis.com/v1beta/openai/` | `https://api.deepseek.com` |
| `model` | `gemini-3.5-flash-lite` | `deepseek-flash` |

To switch to DeepSeek, change those two values and replace only the key in the n8n credential `LLM` (keep the name and the `Bearer ` prefix). `use_json_mode` can optionally be set to `true`. Values were taken from the [Gemini](https://ai.google.dev/gemini-api/docs/openai) and [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing) docs; model names change, so check them there. Free-tier limits are shown per project in Google AI Studio; raise `pause_seconds` if you hit HTTP 429.

Changes to `base_url` or `model` made in the n8n UI are overwritten if the workflow is re-imported; change `code/llm-nodes.js` too if you want them to stick.

## Enrichment behaviour

- A fact is kept only if its supporting quote is really on the cited page; otherwise it is `unknown`. This proves the page says it, not that it is true.
- Business mailboxes only: role addresses (info@, sales@ and similar) or a mailbox named after the company, on the company's domain or a free mail service. Anything else is dropped, including some genuine business addresses.
- The code checks that a quote is on the page, not that the quote actually supports the claim; spot-check `is_manufacturer`.
- If neither page can be fetched, or the LLM reply is invalid, the row is written as `unknown`. To retry it, clear its `enriched_at` cell.
- If the LLM call itself fails (for example HTTP 429 after 5 tries, 5 s apart, the n8n maximum), the row is left empty and picked up on the next run.

## Scoring

The rubric, gate and tiers are described in `docs/target-profile.md`. Every weight, threshold, city and keyword is in `code/scoring-config.json`.

To change the rubric: edit the config, run `node code/build-scoring.js` (with `SPREADSHEET_ID` and `OUT_DIR` as above), import the new `scoring.json`, set `rescore_all` to `true` in the **Scoring settings** node and run it.

- By default only rows with an empty `scored_at` are scored. After re-enriching a row, clear its `scored_at` too, or run with `rescore_all`.
- Headcount and plant counts are read from `size_signal` with simple patterns; unusual wording scores as unknown. Turnover is ignored.
- Product fit counts keyword matches, so a long product list reaches full points easily, and a trader can match as well as a maker.
- Location matches place names in the address text; a street such as "Nagpur Road" in another city would count.

## Email drafts

Sender details are kept out of git. The committed `workflows/drafts.json` holds placeholders, and the Drafts workflow refuses to run while any value is still in square brackets. To set it up:

1. Create the real config from the example: `Copy-Item code/outreach-config.example.json code/outreach-config.json`
2. Fill in the four `sender` values in `code/outreach-config.json` (it is in `.gitignore`).
3. Build into a folder **outside the repository**, with your spreadsheet ID:

   ```
   $env:SPREADSHEET_ID = "<id>"; $env:OUT_DIR = "$env:TEMP\sales-build"
   node code/build-drafts.js
   docker compose cp "$env:OUT_DIR\drafts.json" n8n:/tmp/drafts.json
   docker compose exec n8n n8n import:workflow --input=/tmp/drafts.json
   ```
4. Refresh n8n in the browser.

Repeat steps 2 to 4 whenever the sender details change. A build written inside the repository always uses the placeholders, so the real values cannot end up in the committed workflow. Rules, checks and `draft_status` values are in `docs/outreach.md`.

## Tests

```
node --test code/discovery.test.js code/enrichment.test.js code/scoring.test.js code/drafts.test.js
```
