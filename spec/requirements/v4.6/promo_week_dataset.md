# Promo week: synthetic dataset and expected results

**Synthetic data.** No real user, account or notebook is behind these numbers. They belong to a fictional scenario and must never be presented
as customer evidence.

**Role.** This dataset only tests the calculations. The CEO's report uses simulated usage recorded on `dev`, which has no fixed expected
values. The dates and the filled patterns below belong to the test and do not describe that simulated week.

This is the acceptance fixture for [package 4.6.1](package_4_6_1_chat_pricing_insights.md) (`FR-BI-01`, `FR-BI-02`, `FR-BI-03`). It was
written on 2026-12-23, before any calculation code. Change an expected value only together with the rule that causes it, and record why.

## Period and boundaries

- Promo week: 2026-12-14 00:00:00 UTC (included) to 2026-12-21 00:00:00 UTC (excluded), seven full days.
- 20 accounts (A01 to A20) and 40 active notebooks (N01 to N40).
- Attempts are spread over exactly the number of days listed below.

## Chat attempts

| Notebook | Account | Answered | Refused | Failed | Attempts | Days with an attempt |
| :-- | :-- | --: | --: | --: | --: | --: |
| N01 | A01 | 113 | 13 | 4 | 130 | 7 |
| N02 | A02 | 87 | 10 | 3 | 100 | 6 |
| N03 | A03 | 34 | 5 | 1 | 40 | 5 |
| N04 | A01 | 20 | 2 | 1 | 23 | 4 |
| N05 | A01 | 16 | 2 | 0 | 18 | 3 |
| N06 | A01 | 13 | 1 | 1 | 15 | 3 |
| N07 | A04 | 11 | 1 | 0 | 12 | 3 |
| N08 | A05 | 9 | 1 | 0 | 10 | 2 |
| N09 | A02 | 7 | 1 | 0 | 8 | 2 |
| N10 | A02 | 6 | 0 | 0 | 6 | 2 |
| N11 | A04 | 4 | 0 | 0 | 4 | 2 |
| N12 | A05 | 3 | 1 | 0 | 4 | 2 |
| N13 | A06 | 3 | 0 | 0 | 3 | 2 |
| N14 | A06 | 3 | 0 | 0 | 3 | 2 |
| N15 | A06 | 2 | 0 | 1 | 3 | 2 |
| N16 | A07 | 3 | 0 | 0 | 3 | 1 |
| N17 | A07 | 2 | 1 | 0 | 3 | 1 |
| N18 | A08 | 3 | 0 | 0 | 3 | 1 |
| N19 | A08 | 2 | 0 | 0 | 2 | 1 |
| N20 | A09 | 1 | 0 | 1 | 2 | 1 |
| N21 | A08 | 1 | 0 | 0 | 1 | 1 |
| N22 | A09 | 1 | 0 | 0 | 1 | 1 |
| N23 | A10 | 1 | 0 | 0 | 1 | 1 |
| N24 | A11 | 1 | 0 | 0 | 1 | 1 |
| N25 | A12 | 1 | 0 | 0 | 1 | 1 |
| N26 | A13 | 0 | 1 | 0 | 1 | 1 |
| N27 | A14 | 1 | 0 | 0 | 1 | 1 |
| N28 | A14 | 0 | 1 | 0 | 1 | 1 |
| **Total** | **14 accounts** | **348** | **40** | **12** | **400** | |

N29 to N40 have no chat attempt. Their accounts are A01 (N29), A05 (N30), A14 (N31), A15 (N32, N33), A16 (N34, N35), A17 (N36, N38), A18 (N37), A19 (N39) and A20 (N40).

## Other activity

| Activity | Notebooks | Total |
| :-- | :-- | --: |
| Sources added | 5 each in N01 to N06, 4 each in N07 to N20, 2 each in N21 to N37 | 120 |
| Studio reports | 2 each in N01 to N20 and N28 to N37 | 60 |
| Notebook overview | 1 each in N01 to N40 | 40 |
| Notebook opened | At least once each in N01 to N40. N38 to N40 have no source, chat or Studio activity | |

## Cases that must not distort the result

| Case | Data | Expected handling |
| :-- | :-- | :-- |
| Cancelled attempts | 3 in N01, 2 in N02. Tokens but no `chat.turn` event | Not an attempt. Shown as separate cost and included in Chat's share of AI cost |
| Deleted notebook | N41 (A20) has only a `notebook.deleted` event | Not active |
| Just before the period | Answered attempt in N01 at 2026-12-13 23:59:59 UTC. Its follow-up suggestions start at 2026-12-14 00:00:05 UTC | Ignored, including the cost of its follow-ups |
| Just after the period | Answered attempt in N03 at 2026-12-21 00:00:00 UTC | Ignored, including its cost |
| Only refused | N26 and N28 each have one refused attempt and no answer | Count as notebooks that used Chat |

## Prices and token use

The model names and prices are made up. They are not Google prices.

| Model | Input | Cached input | Output |
| :-- | --: | --: | --: |
| `promo-answer` | $1.00 | $0.10 | $4.00 |
| `promo-lite` | $0.20 | $0.02 | $1.00 |
| `promo-embed` | $0.10 | n/a | n/a |

Prices are per 1,000,000 tokens. As in the real telemetry, input includes cached tokens, and output includes reasoning tokens.

| Work | Tokens | Cost each |
| :-- | :-- | --: |
| Answered attempt | `promo-answer`: 10,000 input, of which 2,000 cached, and 750 output. Follow-up suggestions with `promo-lite`: 2,000 input, 100 output | $0.0117 |
| Refused attempt | `promo-answer`: 8,000 input, 250 output | $0.0090 |
| Failed attempt | `promo-answer`: 6,000 input, no output | $0.0060 |
| Cancelled attempt | `promo-answer`: 5,000 input, no output | $0.0050 |
| Source added | `promo-embed`: 20,000 input. Source Guide with `promo-lite`: 10,000 input, 500 output | $0.0045 |
| Studio report | `promo-answer`: 15,000 input, 3,000 output | $0.0270 |
| Notebook overview | `promo-lite`: 3,000 input, 200 output | $0.0008 |

Two amounts do not come from tokens:

- **Document recognition $0.60**: 4 calls × 15 pages × $0.01 per page, with a made-up price of $10.00 per 1,000 pages. The calls lie within the week and name no notebook. A fifth call at 2026-12-13 23:59:59 UTC is ignored.
- **Hosting $21.00** for the week, from the bill.

## Expected results

Percentages are rounded to one decimal place and costs per answer to four. Ratings use the unrounded values.

| KPI | Expected | Calculation | Rating |
| :-- | --: | :-- | :-- |
| Active notebooks / accounts | 40 / 20 | | |
| Attempts | 400 | 348 + 40 + 12 | |
| 1a. Per account: median | 6 | 14 accounts that used Chat | |
| 1a. Per account: average in the top 10% | 150 | 300 ÷ 2 accounts (A01, A02) | |
| 1a. Per notebook: median | 3 | 28 notebooks that used Chat | |
| 1a. Per notebook: average in the top 10% | 90 | 270 ÷ 3 notebooks (N01, N02, N03) | |
| 1b. Share of attempts, top 10% of accounts | 75.0% | 300 ÷ 400 | Watchlist |
| 1b. Share of attempts, top 10% of notebooks | 67.5% | 270 ÷ 400 | |
| 2a. Usable answer rate | 87.0% | 348 ÷ 400 | Watchlist |
| 2b. AI cost per answer | $0.0129 | $4.5036 ÷ 348 | |
| 2c. Unpaid cost share | 9.6% | $0.4320 ÷ $4.5036 | Ready |
| Cancelled attempts, shown separately | $0.0250 | 5 × $0.0050 | |
| 2d. Estimated full cost per answer | $0.0503 | ($4.5286 + $12.9908) ÷ 348 | |
| 3a. Chat share of AI cost | 61.9% | $4.5286 ÷ $7.3206 | Ready |
| 3a. Documents | 15.6% | ($0.5400 + $0.6000) ÷ $7.3206 | |
| 3a. Studio | 22.1% | $1.6200 ÷ $7.3206 | |
| 3a. Other | 0.4% | $0.0320 ÷ $7.3206 | |
| 3b. Notebooks with document or Studio cost and at most one attempt | 17 | N21 to N37 | |
| 3b. Their document and Studio cost as a share of token cost | 10.3% | $0.6930 ÷ $6.7206 | |
| 4a. Chat adoption | 70.0% | 28 ÷ 40 | Ready |
| 4b. One attempt | 28.6% | 8 ÷ 28 | |
| 4b. Two to four attempts | 35.7% | 10 ÷ 28 | |
| 4b. Five or more attempts | 35.7% | 10 ÷ 28 | |
| 4b. Two or more attempts | 71.4% | 20 ÷ 28 | Ready |
| 4b. Use on two or more days | 53.6% | 15 ÷ 28 | |
| **Overall** | **Watchlist** | Caused by 1b and 2a | **Watchlist** |

The sample is above the minimum of 30 active notebooks and 200 attempts, so the results are not marked directional.
The rating for 1b still rests on only two accounts, and the report must say so.

## Values that reveal a known mistake

| Mistake | Wrong value |
| :-- | :-- |
| Charging cached tokens twice | 2b = $0.0149 |
| Ignoring refused and failed attempts | 2b = $0.0117 |
| Including notebooks without attempts in the median | 1a per notebook = 1.5 |

## Effect of the clarify decisions

The owner decided on 2026-12-23 that cancelled attempts do not count as unpaid Chat cost. The expected results above already follow that rule and did not
change. With the opposite rule, 2b would be $0.0130 and 2c 10.1%, and **2c would move from Ready to Watchlist.** The overall rating would stay Watchlist.
