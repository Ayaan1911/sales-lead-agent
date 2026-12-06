# Evaluation

Run on 6 December 2026 against the `leads` tab of the project Sheet, with `code/evaluate.js`
(download the tab as CSV, then `node code/evaluate.js leads.csv`). The scoring config was **not** changed to
fit the labels.

## Read this first

- **The labels are not an independent ground truth.** They were proposed by an AI from third-party sources
  (company websites, directories and listings) and then checked by a human. They were not blind: the labeller
  could see the system's answers in the same Sheet.
- **The sample is small and narrow.** 20 leads from one discovery search (industry "auto components",
  city "Nagpur"). One row (13, vinayakametal.in) has no label and is left out, so
  n = 19. A single row changes a percentage by about 5 points.
- The numbers below describe this sample only. They are not evidence of how the system does in general.

## Results

| Measure | Result |
|---|---|
| Rows compared | 19 (row 13 unlabelled) |
| Lead or not (gate: Not a lead vs any tier) | 19 / 19 agree |
| Manufacturer check, where the system answered true or false | 9 / 9 agree |
| Manufacturer check, counting `unknown` as a disagreement | 9 / 19 (47.3%) |
| Manufacturer baseline (always answer "false") | 12 / 19 (63.1%) |
| Tier, all rows | 15 / 19 (78.9%) |
| Tier baseline (always answer "Not a lead") | 12 / 19 (63.1%) |
| Tier, on the 7 rows labelled as manufacturers | 3 / 7 |

Percentages are cut to one decimal, not rounded up.

What this means:

- The system never called a non-manufacturer a manufacturer, or the other way round. When the site did not
  say, it wrote `unknown` (project rule 5) instead of `false`. All 10 of those rows were non-companies or
  non-manufacturers by label, and all 10 ended as Not a lead through the gate, which is the right outcome.
  The 47.3% figure is below the "always false" baseline only because `unknown` is counted as wrong.
- The overall tier figure (78.9%) is mostly the easy Not a lead rows. On the real manufacturers the
  system agreed on 3 of 7, and **in every disagreement it gave a higher tier than the label**.

## Confusion tables

Manufacturer check (rows: system, columns: label)

| system \ label | true | false |
|---|---|---|
| true | 7 | 0 |
| false | 0 | 2 |
| unknown | 0 | 10 |

Tier (rows: system, columns: label)

| system \ label | Hot | Warm | Cold | Not a lead |
|---|---|---|---|---|
| Hot | 3 | 2 | 0 | 0 |
| Warm | 0 | 0 | 2 | 0 |
| Cold | 0 | 0 | 0 | 0 |
| Not a lead | 0 | 0 | 0 | 12 |

## Every disagreement

The Sheet does not record why a label was chosen, so the reason given is what the system did. Where the
label's reasoning is inferred, it says "likely".

### Manufacturer: system `unknown`, label `false` (10 rows, all gated to Not a lead)

| Row | Domain | What it is | Why the system said unknown |
|---|---|---|---|
| 4 | tracxn.com | Company data platform | Its own site, but no page says it manufactures anything |
| 5 | msmeindustries.com | Directory / listing | Not a company's own site; no manufacturer claim found |
| 7 | industry-report.net | Market report site | Not a company's own site; no manufacturer claim found |
| 9 | skyscrapercity.com | Forum | Could not tell if it is a company site; no claim found |
| 16 | mycorporateinfo.com | Company registry data | Could not tell if it is a company site; no claim found |
| 17 | iadv.io | Listing site | Not a company's own site; no manufacturer claim found |
| 18 | rocketreach.co | Contact data service | Could not tell if it is a company site; no claim found |
| 19 | valuepickr.com | Investor forum | Not a company's own site; no manufacturer claim found |
| 20 | tavily.com | The search API used by Discovery | Its own site, but no manufacturer claim |
| 21 | dvconsulting.co.in | Business consultancy, Ahmedabad | Its own site, but no manufacturer claim |

These ten show that Discovery returns many non-companies (directories, forums, data sites). The gate removes
them; they cost one LLM call each.

### Tier: system higher than the label (4 rows)

| Row | Domain | System | Label | Points (from `score_reasons`) | Reason |
|---|---|---|---|---|---|
| 6 | aerocom.in | Hot 88 | Warm | location 25, products 25 (6 matches), size 8 (unknown), contact 20, evidence 10 | Reaches Hot with no size information: a long product list saturates product fit, and unknown size still earns 8 |
| 11 | keicnc.com | Hot 88 | Warm | location 25, products 25 (6 matches), size 8 (unknown), contact 20, evidence 10 | Same pattern as row 6 |
| 12 | takshiauto.com | Warm 58 | Cold | location 0 (unknown), products 8, size 20 ("more than 500 associates in 5 locations"), contact 20, evidence 10 | Location unknown, yet contact + evidence + size give 50. Five locations meets the "two or more plants" rule for full size points although "more than 500" is above the 20 to 500 range. Likely labelled Cold as a large firm with no known local site |
| 15 | micro-industries.com | Warm 63 | Cold | location 10 (Mumbai), products 25 (4 matches), size 8 (unknown), contact 10 (phone), evidence 10 | Outside the target area but still Warm; likely labelled Cold for the location |

Common cause: contact (20) and evidence (10) are earned by almost any real company site, unknown size earns
8, and keyword counting gives full product points to any long list. Together that is 63 points before
location is considered, so Hot (70) is easy to reach. This is listed as a known limitation; the config was
left as it is so that this evaluation stays honest.

## Draft re-test (new prompt)

Run on 6 December 2026 with the committed `code/outreach.js` prompt (model `gemini-3.5-flash-lite`,
temperature 0.2). Rows 6, 8 and 11 still showed the old `drafted` status in the Sheet, so their five
draft columns (X to AB) were cleared first; the old Gmail drafts had already been deleted. The Drafts workflow
then wrote three new Gmail drafts (Gmail returned a draft ID for each; nothing was sent).

| Row | Greeting | Products named | Area | Address or praise words | Words (greeting + text, no signature) |
|---|---|---|---|---|---|
| 6 aerocom.in | `Hello Aerocom Automotives Pvt Ltd. team,` | 2 | Hingna, Nagpur | none | 59 |
| 8 emkaytools.com | `Hello Emkay team,` | 2 | Hingna, Nagpur | none | 54 |
| 11 keicnc.com | `Hello Khosla Engineering Industries team,` | 2 | Hingna, Nagpur | none | 54 |

All three are under the 110-word limit, ask about a short call and say the message can be ignored. No prompt
change was needed. These are still pattern checks: every draft must be read against its row before it is sent.
