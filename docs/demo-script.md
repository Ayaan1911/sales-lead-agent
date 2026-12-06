# Demo script

About 6 minutes. Spoken text for each step is in `docs/narration.md`.

## Before recording

- `docker compose up -d`, then `node code/check-setup.js`: all PASS.
- Both Google credentials signed in within the last 7 days.
- Browser tabs: n8n (workflow list), the Google Sheet (`leads` tab), Gmail Drafts.
- Use a Sheet that already has a scored run, so slow steps can be shown from results. Run one fresh Discovery
  live only if there is time.
- Hide or crop anything showing sender details, API keys or the credentials page.

## Steps

| # | Show | Do | Point out |
|---|---|---|---|
| 1 | README pipeline diagram | Scroll the Mermaid diagram | Five workflows, one Sheet, drafts only |
| 2 | Discovery form | Enter `auto components`, `Nagpur`, 10 | Form input, Tavily search, only new domains appended |
| 3 | Sheet, columns A to H | Scroll new rows | Mix of real companies and directories / forums |
| 4 | Enrichment workflow | Run it, open one execution | Fetch site, LLM extracts facts, code checks each quote is on the page |
| 5 | Sheet, `evidence` and `source_pages` | Open one cell | Every fact keeps a quote and URL; missing facts are `unknown` |
| 6 | `code/scoring-config.json`, then Scoring workflow | Run Scoring | Rubric is fixed numbers in code; no LLM decides the score |
| 7 | Sheet, `score_reasons` | Read one Hot and one Not a lead | Plain-language reasons; gate removes non-manufacturers |
| 8 | Drafts workflow | Run it | Only Hot leads with a business email; at most 5 per run |
| 9 | Gmail Drafts | Open one draft | "Hello <company> team,", area and 1 to 2 products, under 110 words, not sent |
| 10 | Sheet, `draft_status` | Show `drafted` / `no email` | Every draft is recorded on its row |
| 11 | `docs/evaluation.md` | Scroll the results table | Honest numbers, including where it is weak |
| 12 | Terminal | `node --test` | 81 tests, including one that fails if a send operation appears |

## If something goes wrong live

- Google auth error: switch to the prepared Sheet and say the 7-day Testing-mode sign-in expired.
- HTTP 429 from the LLM: show the earlier execution instead; mention `pause_seconds`.
- Discovery finds nothing new: all domains are already in the Sheet; show the existing rows.
