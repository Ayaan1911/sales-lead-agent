# sales-lead-agent

An n8n-based agent that finds and qualifies sales leads for a warehousing and logistics business. A form
takes an industry and city, Tavily finds companies, their websites are read, an LLM extracts facts (each with
a quote and source URL), **code** scores each lead with a fixed rubric, results go to Google Sheets, and Hot
leads with a business email get a Gmail **draft**. Nothing is ever sent automatically.

- Rules and phases: [`CLAUDE.md`](CLAUDE.md)
- Target profile and rubric: [`docs/target-profile.md`](docs/target-profile.md)
- Measured results on 19 hand-labelled leads: [`docs/evaluation.md`](docs/evaluation.md)
- Handover and known limitations: [`docs/HANDOVER.md`](docs/HANDOVER.md)

## Pipeline

```mermaid
flowchart LR
  F["n8n form<br/>industry + city"] --> D["Discovery<br/>Tavily search"]
  D -->|new domains| S[("Google Sheet<br/>leads tab")]
  S --> E["Enrichment<br/>read website, LLM extracts facts,<br/>code checks each quote is on the page"]
  E --> S
  S --> SC["Scoring<br/>gate + fixed weighted rubric<br/>in code, no LLM"]
  SC --> S
  S --> DR["Drafts<br/>Hot + business email only<br/>LLM writes, code checks"]
  DR -->|draft only, never sent| G["Gmail Drafts"]
  DR --> S
  G --> H["A person reads, edits, sends"]
```

| Workflow file | Start | What it does |
|---|---|---|
| `workflows/setup-sheet.json` | manual, once | Creates the `leads` tab, writes all 30 column headers and adds dropdowns to the two label columns |
| `workflows/discovery.json` | form | Finds companies with Tavily (up to 3 searches) and appends new domains |
| `workflows/enrichment.json` | manual | Up to 10 rows with an empty `enriched_at`: fetches the site, extracts facts with an LLM, writes them to the same row |
| `workflows/scoring.json` | manual | Scores enriched rows with the rubric in `code/scoring-config.json` and writes score, tier and reasons |
| `workflows/drafts.json` | manual | Up to 5 Hot rows with a business email: writes an email and saves it as a Gmail draft |

## Setup

You need Docker Desktop, Node.js 18 or newer (for the tests, build scripts and checks), git, a Google account,
a Tavily account and an LLM API key (Gemini by default, DeepSeek supported). Commands are for PowerShell.

### 1. Get the code and check it

```
git clone https://github.com/Ayaan1911/sales-lead-agent.git
cd sales-lead-agent
node --test
node code/check-setup.js
```

`check-setup.js` checks Docker, that n8n answers on port 5678, the workflow files, the config files, and that
no secrets, credential files or real sender details are tracked by git. It prints PASS / WARN / FAIL and exits
with 1 on any FAIL. Before step 2 the n8n check fails; that is expected.

### 2. Start n8n

```
docker compose up -d        # then open http://localhost:5678 and create the owner account
docker compose down         # stop (data is kept in the n8n_data volume)
```

n8n listens on 127.0.0.1 only. `docker compose down -v` also deletes all n8n data, including credentials.

### 3. Google Cloud OAuth (Testing mode)

1. In the [Google Cloud console](https://console.cloud.google.com/) create a project.
2. **APIs & Services > Library**: enable **Google Sheets API** and **Gmail API**.
3. **OAuth consent screen**: user type **External**, publishing status **Testing**. Add your own Google
   account under **Test users**.
4. **Credentials > Create credentials > OAuth client ID**, type **Web application**. Under
   **Authorized redirect URIs** paste the redirect URL shown in the n8n credential dialog
   (normally `http://localhost:5678/rest/oauth2-credential/callback`).
5. Keep the client ID and secret for step 6. Do not save them in this folder.

In Testing mode Google expires the sign-in after **7 days**. When Sheets or Gmail nodes start failing with an
auth error, open the credential in n8n and click **Sign in with Google** again.

### 4. Create the Sheet

Create an empty Google Sheet. Its ID is the long part of the URL between `/d/` and `/edit`. The Setup sheet
workflow adds the `leads` tab and the headers.

### 5. Sender details

```
Copy-Item code/outreach-config.example.json code/outreach-config.json
```

Fill in the four `sender` values in `code/outreach-config.json`. It is git-ignored, and the Drafts workflow
refuses to run while any value is still in square brackets.

### 6. n8n credentials

In n8n, **Credentials > Add credential**. The names must match exactly:

| Name | Type | Values |
|---|---|---|
| `Google Sheets account` | Google Sheets OAuth2 API | client ID and secret from step 3, then **Sign in with Google** |
| `Gmail account` | Gmail OAuth2 API | same client ID and secret, then **Sign in with Google** |
| `Tavily` | Header Auth | name `Authorization`, value `Bearer <your Tavily key>` (key from [tavily.com](https://tavily.com)) |
| `LLM` | Header Auth | name `Authorization`, value `Bearer <your LLM key>` (Gemini key from Google AI Studio) |

Keys are entered only in the n8n UI. They are never written to a file in this repository.

### 7. Build and import the workflows

The committed workflows contain `SPREADSHEET_ID_PLACEHOLDER` and placeholder sender details. Build your own
copies into a folder **outside the repository**, then import them:

```
$env:SPREADSHEET_ID = "<your sheet id>"; $env:OUT_DIR = "$env:TEMP\sales-build"
node code/build-setup.js; node code/build-discovery.js; node code/build-enrichment.js; node code/build-scoring.js; node code/build-drafts.js
docker compose exec n8n rm -rf /tmp/sales-build
docker compose cp "$env:OUT_DIR" n8n:/tmp/sales-build
docker compose exec n8n n8n import:workflow --separate --input=/tmp/sales-build
```

Refresh n8n in the browser. On a new n8n install the credential IDs in the files do not exist yet, so open
each workflow, click every node with a warning and pick the credential of the same name, then save.

### 8. Run

1. **Setup sheet**: run once. It stops without writing if the header row already differs.
2. **Discovery**: open the form (Test URL in the form node), enter an industry and city.
3. **Enrichment**, then **Scoring**, then **Drafts**: run each manually.
4. Read each Gmail draft against its Sheet row, edit it, and send it yourself.

## Switching the LLM provider to DeepSeek

The provider is set in the **LLM settings** node of the Enrichment and Drafts workflows (defaults in
`code/llm-nodes.js`). Both use the OpenAI-compatible chat completions format.

| Value | Gemini (default) | DeepSeek |
|---|---|---|
| `base_url` | `https://generativelanguage.googleapis.com/v1beta/openai/` | `https://api.deepseek.com` |
| `model` | `gemini-3.5-flash-lite` | `deepseek-flash` |

1. In both workflows change `base_url` and `model` in **LLM settings** (`use_json_mode` can be set to `true`).
2. In the n8n credential `LLM` replace only the key; keep the name `Authorization` and the `Bearer ` prefix.
3. To make it permanent, change the same two values in `code/llm-nodes.js` and rebuild. A re-import
   overwrites edits made in the n8n UI.

Model names change; check the [Gemini](https://ai.google.dev/gemini-api/docs/openai) and
[DeepSeek](https://api-docs.deepseek.com/quick_start/pricing) docs. Raise `pause_seconds` if you see HTTP 429.

## How it behaves

**Enrichment**
- A fact is kept only if its supporting quote is really on the cited page; otherwise it is `unknown`. This
  proves the page says it, not that it is true, and not that the quote supports the claim.
- Business mailboxes only: role addresses (info@, sales@ and similar) or a mailbox named after the company.
- If no page can be fetched or the LLM reply is invalid, the row is written as `unknown`. To retry, clear its
  `enriched_at`. If the LLM call itself fails (for example HTTP 429 after 5 tries), the row is left empty for
  the next run.

**Scoring** (rubric in `docs/target-profile.md`, numbers in `code/scoring-config.json`)
- Only rows with an empty `scored_at` are scored. After changing the config, rebuild, re-import and run with
  `rescore_all` set to `true` in **Scoring settings**.
- Size is read from `size_signal` with simple patterns; turnover is ignored. Product fit counts keyword
  matches, so long product lists reach full points easily. Location matches place names in the address text.

**Drafts** (rules and checks in `docs/outreach.md`)
- Code writes the greeting `Hello <company name> team,` and the signature. The LLM writes at most 110 words
  naming the area and one or two products. Code rejects replies with addresses, praise words, invented
  numbers or claims, or a missing call question or "ignore" line, and marks the row `failed`.
- A domain with any `draft_status` is never drafted again. To retry, delete the Gmail draft and clear the
  five draft cells.

## Evaluation

Columns `my_is_manufacturer` and `my_tier` (AC and AD) are for hand labels. Download the `leads` tab as CSV
(**File > Download > CSV**; `*leads*.csv` is git-ignored) and run:

```
node code/evaluate.js leads.csv
```

Results and their limits are in [`docs/evaluation.md`](docs/evaluation.md).

## Tests

```
node --test
```

The tests cover the pure logic and run the Code nodes of the Discovery, Enrichment, Scoring and Drafts workflows in a sandbox. `drafts.test.js`
fails if any workflow gains a Gmail send operation.

## Common mistakes

| Symptom | Cause and fix |
|---|---|
| Nodes show "credential not found" after import | Credential IDs differ on a new install. Open each node and pick the credential with the matching name. |
| Tavily or LLM returns 401 | The Header Auth value must be `Bearer <key>` (with the space) and the name exactly `Authorization`. |
| Google sign-in says "Access blocked" | Your account is not listed under **Test users** on the consent screen. |
| Google sign-in says `redirect_uri_mismatch` | The redirect URI in the OAuth client must match n8n's exactly (`localhost`, not `127.0.0.1`). |
| Sheets or Gmail return 403 "API has not been used" | Enable Google Sheets API and Gmail API in the same Cloud project. |
| Everything Google failed after about a week | Testing mode expires sign-ins after 7 days. Reconnect both Google credentials. |
| "Requested entity was not found" from Sheets | The workflow still has `SPREADSHEET_ID_PLACEHOLDER`. Build with `SPREADSHEET_ID` set and re-import. |
| Drafts stops with "Fill in ..." | It was built inside the repo (placeholders) or `outreach-config.json` still has `[FILL IN]`. Build with `OUT_DIR` outside the repo. |
| Setup sheet stops: "header row differs" | Columns were renamed or moved. Restore the order; setup never overwrites a different header. |
| A row is never processed again | `enriched_at`, `scored_at` or `draft_status` is filled. Clear that cell (and its Gmail draft) to redo it. |
| HTTP 429 from the LLM | Free-tier rate limit. Raise `pause_seconds` in **LLM settings**. |
| My changes in the n8n UI disappeared | A re-import overwrites them. Change `code/` and rebuild instead. |
| `n8n execute` says port 5679 is in use | The running n8n holds the task broker port. Add `-e N8N_RUNNERS_BROKER_PORT=5690` to `docker compose exec`. |
| `/tmp/...` paths break in Git Bash | Git Bash rewrites them. Use PowerShell or set `MSYS_NO_PATHCONV=1`. |
| Port 5678 is already in use | Another n8n is running. Stop it or change the left port in `docker-compose.yml`. |
