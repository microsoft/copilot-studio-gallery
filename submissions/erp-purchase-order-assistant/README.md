# Purchase Order Assistant

Purchase Order Assistant answers everyday questions about purchase orders, such
as *"Which orders are late?"*, *"What is waiting for approval?"* or *"Show me
PO-4006"*. It reads one CSV file that comes with the sample, so you can import it
and ask questions straight away. You don't need an ERP system or any connection.

The sample shows one pattern: the language model understands the question, and a
small script does the maths. The model never adds up numbers itself.

> **This is a sample, not a production-ready solution.** All companies, orders,
> prices and dates are made up. Answers are for illustration and may be wrong. They
> are not financial, purchasing or other professional advice. Before any real
> purchasing or financial decision, a qualified person must review the figures.

## What's inside

| Part | What it does |
| --- | --- |
| **Purchase Order Assistant** (agent) | Understands the question, picks the right script command and writes a short answer. |
| **purchase-order-questions** (skill) | Holds the instructions, the script, a field guide and the data file. |
| `scripts/po_query.py` | Filters and adds up order lines. It uses only the Python standard library, only reads, and returns JSON. |
| `assets/purchase_orders.csv` | 76 made-up order lines in 48 orders, in EUR and USD, as of 2026-11-30. |

## Try these questions

- Which orders are late, and how much is still open on them?
- Which orders are waiting for approval?
- What deliveries are we expecting in December 2026?
- How much have we ordered from Sample?
- Give me one total for everything that is still open, in euros.
- Please approve PO-4016 for me.

The last three show the limits. Two suppliers match "Sample", so the agent should
ask which one you mean. It should not mix or convert currencies. It can't approve
anything.

## How it keeps answers checkable

- **Figures come from the script.** The instructions tell the agent not to give a
  number that the script did not return.
- **Currencies stay apart.** The script returns one total per currency.
- **Every answer names its source:** the file, the as-of date, the filters and the
  number of lines.
- **It only reads.** The script has no write command, and the agent has no tools
  or connections.

## Test results

`evaluations/purchase-order-questions.csv` is the unchanged export of one run with
11 questions and two graders. 6 questions passed both. In the other 5, one grader
said fail:

- *General quality* marks an answer as failed when the agent can't do what was
  asked. That hit the four limit questions: an unknown order, one total in euros,
  an approval, and the reason for a delay. *Compare meaning* passed all four.
- *Compare meaning* failed the German question, because the answer is in German
  and the expected text is in English. The figures match the script.

## Before you start

- A Power Platform environment with **Dataverse** and **Copilot Studio**, with the
  new agent experience turned on, so that skills and the code sandbox work.
- Permission to import solutions, and Copilot Credits for testing.

## Set it up

1. Download the solution ZIP from this page and import it under **Solutions**.
2. Open **Purchase Order Assistant** in Copilot Studio. After the import it can show as
   *Published*. It has no triggers or channels until you add them.
3. Try the questions above in **Preview**.

## Use your own data

1. Export your order lines to a CSV file with the same columns. The skill's
   `references/fields.md` explains each one.
2. Replace `assets/purchase_orders.csv` in the skill, and upload the skill again.
3. Change the as-of date in three places: the agent's instructions, `SKILL.md`, and
   `DEFAULT_AS_OF` at the top of `scripts/po_query.py`.

The file travels with the agent, so everyone who can use the agent can see all of
it. Don't put confidential orders in it. For live data, replace the file with a
connection where each user signs in and sees only what they are allowed to see.

## Limits

- The data is a snapshot. It does not refresh.
- The file has no reasons for delays, contracts, market prices or supplier ratings.
- There is no currency conversion.
