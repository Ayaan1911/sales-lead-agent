# Outreach drafts

The Drafts workflow writes a short email for each Hot lead with a business email address and saves it as a **Gmail draft**. It never sends. A person reads, edits and sends each one.

## Which rows

- `tier` is Hot, `contact_email` is a single valid address and `draft_status` is empty: drafted, at most 5 per run.
- Hot with no email: `draft_status` is set to `no email`.
- A domain with any `draft_status` is never drafted again.

## What the model is given

The verified company name, products, location, the supporting quotes for those facts, and the sender details from `code/outreach-config.json` (git-ignored; see the README for how to create it). It is not given the recipient's address, phone number or page addresses.

## The email

At most about 120 words, one or two facts from the row, a question about a short call, and a line saying the message can be ignored. The signature is added by code from the sender details.

## Checks in code

A reply is rejected, and the row marked `failed`, if it:

- is not JSON with a subject and body, or is too short or too long;
- contains a placeholder such as `[Name]`;
- contains a number, link or address that is not in the row or sender details;
- contains common made-up claims (discounts, deadlines, guarantees, "our clients", "following up" and similar);
- has no question about a call, no "ignore" line, or mentions no fact from the row.

These are pattern checks. They cannot prove every sentence is true, so **read every draft against the row before sending**.

## `draft_status` values

| Value | Meaning |
|---|---|
| `drafted` | The draft is in Gmail; `draft_id` and `drafted_at` are filled |
| `no email` | Hot, but no business email |
| `failed` | The reply was rejected (reason in `draft_body`), or Gmail did not confirm the draft |

To retry a `failed` row, check Gmail Drafts for it first, then clear its `draft_status` cell. If the LLM call itself fails (for example a rate limit), the row is left empty and picked up next run.
