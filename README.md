# sales-lead-agent

An n8n-based AI agent that finds and qualifies sales leads. A form takes a target customer profile, Tavily finds companies, their websites are read, DeepSeek extracts facts, code scores each lead, results go to Google Sheets, and Hot leads get Gmail drafts (never sent).

See `CLAUDE.md` for rules and phases, and `docs/target-profile.md` for the draft profile.

## Run n8n

Requires Docker.

```
docker compose up -d      # start, then open http://localhost:5678
docker compose down       # stop (data is kept in the n8n_data volume)
```

To delete all n8n data as well: `docker compose down -v`.
