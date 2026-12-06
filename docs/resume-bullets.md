# Resume bullets

Every number here comes from `docs/evaluation.md` or the test suite. Keep the caveats when you use them: the
evaluation is 19 leads from one search (auto components, Nagpur), and the labels were AI-proposed from
third-party sources, human-checked and not blind. Do not round these into general accuracy claims.

## Bullets

- Built a lead-qualification pipeline in n8n (5 workflows) that finds companies with Tavily, extracts website
  facts with an LLM and keeps a verified quote and source URL for every fact, writing `unknown` instead of
  guessing.
- Kept lead scoring out of the LLM: a tested, config-driven weighted rubric with a hard gate; on 19
  hand-labelled leads the lead / not-a-lead decision matched all 19, and the manufacturer check was correct in
  all 9 cases where it gave an answer.
- Evaluated tier quality honestly: 3 of 7 real manufacturers matched the hand-labelled tier, with every miss
  rated too high; documented the cause (Hot too easy to reach) instead of tuning the rubric to the labels.
- Added LLM-written Gmail drafts with code-side checks (invented numbers and claims, addresses, praise words,
  length) and a draft-only design enforced by a test; all 3 drafts in the final re-test passed.
- Kept secrets and personal sender details out of git with placeholder builds and a setup check that scans
  tracked files; 81 automated tests, including sandbox runs of the generated workflow Code nodes.

## Do not claim

- An overall "accuracy" percentage without the sample size and label caveats.
- Time saved, reply rates or sales results: none were measured.
- That drafts are always correct: the checks are patterns and every draft needs a human read.
