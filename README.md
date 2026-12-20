# Proofix Master AI - Context War (Klymb AI Hackathon, Problem 1)

Agent for a fictional campus placement office. Given a case ID, a question and up to 30 short records, it decides whether a student qualifies and cites the smallest set of records (1 to 5) that proves the decision.

## API

`POST /api/context-war`

Request:
```json
{ "caseId": "C001", "question": "Is Asha eligible for the Nexa placement drive?",
  "documents": [ { "id": "D1", "text": "Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs." } ] }
```
Response:
```json
{ "decision": "eligible", "evidence": ["D1", "D3", "D5"] }
```
`decision` is `eligible`, `ineligible` or `insufficient_info`. `evidence` holds 1 to 5 distinct IDs that exist in the request. A duplicate, unknown or missing ID, or more than five IDs, would make a response invalid (score zero), so every response is checked before it is returned. See the four `*.json` examples and `docs.html` for the full API page.

Errors: `400` for invalid JSON or a packet with no usable records; `405` for any method except POST. A record with a repeated ID (first kept) or no ID (skipped) does not cause an error.

## Rules from the problem statement

- A final policy replaces its draft.
- An official correction replaces the earlier record; in a chain the latest correction wins.
- Unofficial or misleading messages never override official records.
- A proven disqualifier is enough for `ineligible`, even if other facts are missing.
- Otherwise, missing evidence or conflicting records of equal authority give `insufficient_info`.
- Evidence is the policy plus only the records that prove the outcome.
- `insufficient_info` cites the policy plus either the gap notice or both conflicting records (one reason is enough). If only a draft policy exists, the draft is cited.
- If an amended clause affects the decision, both the original policy and the amendment are cited.

Scoring: a correct decision earns 40 points; evidence earns up to 60 points with `120 x matching IDs / (submitted + expected)`. Demo case: `D1, D3, D5` = 100, `D1, D3` = 88, the correct three plus two unrelated records = 85.

## How it works

Deterministic, rule-based engine (no LLM at runtime), in the repo root:

1. `classify.js` - policy, draft, final, student fact, official correction, unofficial message.
2. `authority.js` - final replaces draft; official correction replaces the record it references (chains use the latest); unofficial messages and other students' records are ignored.
3. `policy.js` - converts policy text into generic conditions (field, operator, value): numeric comparisons, counts, allowed values, required or forbidden states, OR groups. Nothing is hardcoded to CGPA or backlogs.
4. `evaluate.js` - each condition becomes satisfied, violated, unknown or conflict.
5. `evidence.js` - picks the smallest proving set.
6. `validate.js` - enforces the output contract.

An unreadable mandatory policy clause gives `insufficient_info` rather than a guess.

## Tests (29)

```bash
npm test                # 29 tests
npx vercel dev          # local site + API
```

The dashboard's Test center runs 29 cases against the live API:

| Group | Tests | Covers |
|---|---|---|
| Problem | 1-10, 29 | Demo case, outdated stricter draft, CGPA below minimum, missing CGPA, official correction, correction chain, misleading WhatsApp message, one changed fact reversing the answer, conflicting official records, disqualifier with another fact missing |
| Hidden-style | 11-19 | Different student and fields, another student's record ignored, two drives in one packet, policy amended by a correction, only a draft policy, OR condition, full 30-record packet |
| Request | 20-22 | Repeated ID and missing ID still give a valid response; empty list returns 400 |
| Output rule | 23-28 | Five distinct known IDs accepted; six IDs, unknown ID, duplicate ID, empty evidence and unknown decision rejected |

## Deploy

Push to GitHub and import the repo in Vercel (no build settings). `api/context-war.js` becomes the endpoint; the dashboard files in the repo root are served as the site.

## Structure (flat layout)

```
api/context-war.js     Vercel function
index.js ... util.js   decision engine (index, classify, authority, policy, evaluate, evidence, validate, util)
index.html, style.css, app.js, docs.html   dashboard and API docs
engine.test.js         tests
eligible/ineligible/insufficient/conflict.json   request/response examples
```

The dashboard only collects the packet and shows the API result; it never decides eligibility.

## Limits

Policy text is parsed with rules, so unusual phrasings may return `insufficient_info`. Extend `policy.js` for new patterns. The evaluator's own hidden cases were not available, so all tests are my own.
