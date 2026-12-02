# Target Customer Profile and Scoring Rubric

> **DRAFT: awaiting my brother's approval.** Nothing here is final until he signs off.

## What we sell

Warehousing and logistics services.

## Who we sell to

Small and mid-size manufacturers.

## Where

- Nagpur area: Nagpur, Hingna, Butibori, Kalmeshwar
- Raipur-Bhilai area: Raipur, Bhilai, Durg, Urla

## Gate

A lead is scored only if its website is a company's own website **and** the website says the company is a manufacturer. If either is false or unknown, the tier is **Not a lead** and there is no score.

## Rubric (100 points)

| Criterion | Max | How points are given |
|---|---|---|
| Location | 25 | In a target city or area: 25. Elsewhere in Maharashtra or Chhattisgarh: 10. Anywhere else, or unknown: 0. |
| Products fit | 25 | Number of different products that match a target industry (auto components, steel, fabrication, engineering, machining, foundry, food processing, FMCG, packaging, plastics): none 0, one 8, two 15, three or more 25. |
| Size fit | 20 | 20 to 500 people, or two or more plants or locations: 20. Unknown, or in between (10 to 19, or 501 to 1000 people): 8. Fewer than 10 or more than 1000 people: 3. |
| Contact available | 20 | Business email: 20. Phone only: 10. None: 0. |
| Supporting evidence | 10 | Every fact used has a quote and page address: 10. Otherwise 0. |

## Tiers

| Tier | Score |
|---|---|
| Hot | 70 or more |
| Warm | 40 to 69 |
| Cold | below 40 |
| Not a lead | failed the gate |

All numbers, cities and keywords are in `code/scoring-config.json`.

## To confirm

- Are the weights and tier limits right?
- Industry segments and their keywords
- Company size range (employees / turnover)
- Signals of a good fit (e.g. growth, new plant, export activity)
- Disqualifiers (e.g. industry associations, traders)
- Decision-maker titles to contact
