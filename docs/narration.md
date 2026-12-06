# Narration

Spoken text for `docs/demo-script.md`, one paragraph per step. About 6 minutes at a normal pace.

**1. Pipeline.** This is a sales lead agent for a warehousing and logistics business. It runs on n8n on my
own machine. It finds manufacturers, reads their websites, scores them, and writes email drafts for the best
ones. It never sends an email: a person reviews and sends every one.

**2. Discovery.** I give it an industry and a city. It searches with Tavily and adds every new company domain
to a Google Sheet. Domains already in the Sheet are skipped.

**3. Raw results.** Search results are noisy. Some of these are real manufacturers; others are directories,
forums and data sites. The next steps have to sort that out.

**4. Enrichment.** For each row it fetches the homepage and an about or products page, and an LLM pulls out
facts: is this a manufacturer, what they make, where they are, how big, and a business contact. The LLM must
give a quote for each fact, and code checks that the quote is really on the page. If it is not, the fact
becomes "unknown". The system never guesses.

**5. Evidence.** So every fact in the Sheet has the quote and the page it came from. Anyone can check it.

**6. Scoring.** Scoring is plain code with fixed numbers, not the LLM. First a gate: it must be a company's
own website and say it manufactures. Then points for location, product fit, size, contact and evidence, out
of 100. Seventy or more is Hot.

**7. Reasons.** Each row says exactly where its points came from. The directories and forums fail the gate
and become "Not a lead".

**8. Drafts.** For Hot leads with a business email, the LLM writes a short email. It only sees the area and
product names, not the full website text. Code then checks the reply: no invented numbers or claims, no
street addresses, no praise words, a question about a call, and a line saying they can ignore it.

**9. Gmail.** The draft lands in Gmail Drafts. Greeting and signature are added by code. It is short and
specific, and it waits for a person.

**10. Status.** The Sheet records what happened to each lead, so nothing is drafted twice.

**11. Evaluation.** I compared the system with 19 hand labels. The labels were proposed by an AI from other
sources and checked by a person, they were not blind, and the sample is small. On whether something is a lead
at all, it agreed on all 19. When it answered whether a company is a manufacturer, it was right 9 times out
of 9; otherwise it said "unknown". But on the 7 real manufacturers it matched the tier only 3 times, and every
miss was rating a lead too high. Hot is too easy to reach, and that is the first thing to fix.

**12. Tests.** There are 81 automated tests, including one that fails if any workflow ever gains the ability
to send an email.
