# Sales Lead Agent

An n8n workflow that takes a target customer profile from a form, finds companies with Tavily, reads their websites, extracts facts with an LLM (provider set in the workflow; Gemini now, DeepSeek later), scores each lead with a fixed weighted rubric, writes results to Google Sheets and saves Gmail drafts for Hot leads.

## Rules

1. Never commit or print API keys or secrets.
2. Credentials are entered by the user in the n8n UI. Never ask for them in chat or write them to files.
3. No LinkedIn scraping.
4. Never send emails. Only create Gmail drafts.
5. Write `unknown` instead of guessing a fact.
6. Every extracted fact keeps its source URL.
7. The LLM extracts facts and writes text. Scoring is done in code, not by the LLM.

## Layout

- `docker-compose.yml` runs n8n locally on 127.0.0.1:5678
- `workflows/` exported n8n workflow JSON (mounted at `/home/node/workflows`)
- `code/` tested logic, the build scripts that paste it into workflow Code nodes, and `scoring-config.json` (rubric weights and lists)
- `docs/` target profile and notes

## Phases

1. Foundation: repo, Docker, n8n running, docs
2. Discovery: form input, Tavily company search, new companies appended to the Google Sheet (`leads` tab)
3. Enrichment: read websites, LLM fact extraction with source URLs
4. Scoring: fixed weighted rubric in code (no LLM), gated, Hot/Warm/Cold or Not a lead; adds scores to the existing Sheet rows
5. Email drafts: Gmail drafts for Hot leads only
6. Testing and demo
