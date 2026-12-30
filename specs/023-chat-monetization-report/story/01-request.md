> **Fictional scenario.** The CEO, the company, the users and the promo are invented for a product engineering exercise. In the report, our own test usage stands in for the promo users.

<!-- Step 1 of the feature story. The text below is the request as received. Do not edit it. -->

# Stakeholder Brief: Monetizing Grounded Notebook Chat

**From:** CEO / Head of Product  
**To:** Senior Product Engineer  
**Date:** December 23, 2026  
**Subject:** We need real numbers before we put a price tag on Chat

---

## Context & Commercial Strategy

Last week we opened up our **Notebook Chat** feature to users for free as a launch promo. Early feedback is encouraging—people like asking questions directly against their uploaded sources—and our goal is to turn this into our primary revenue driver next quarter.

Here is the monetization model I am leaning toward:

1. **Freemium Hook:** Give every account a small monthly allowance of free chat answers so new users experience the magic right away.
2. **Paid Pro Tier (Predictable Subscription):** Charge a flat monthly seat price that includes a generous monthly chat allowance designed to cover ~90% of normal business users profitably.
3. **High-Volume / Overage Tier:** Protect our gross margin against power users who hammer the AI all day, either with a hard cap or an upgrade trigger into a higher tier.
4. **Fair-Usage Promise:** We must **never** burn a customer's paid allowance when the system refuses to answer or throws an error—even though those failed attempts still cost us money in AI API bills.

Right now, I am flying blind. Before I lock in tier limits and monthly pricing in next week's strategy review, I need hard numbers from our promo usage—not guesses or vendor calculator estimates.

---

## What I Need to Know (User Stories & Business KPIs)

### 1. Where to Draw the Line Between Free and Pro
> **As the CEO,** I want to see how heavily different notebooks actually use chat—comparing a typical active notebook against our heaviest power-user notebooks—so that I can set a Free tier limit that converts real users and a Pro tier allowance that doesn't get wiped out by heavy accounts.

**What I need answered:**
- How many chat questions does a typical (median) active notebook ask versus our top 10% heaviest notebooks?
- How concentrated is usage? Are a handful of "whale" notebooks responsible for most of our chat volume?

---

### 2. True Unit Cost per Useful Answer (and Hidden AI Waste)
> **As the CEO,** I want to know what a single *successful* chat answer truly costs us—including the hidden AI cost of refused or failed attempts that we cannot charge customers for—so that I can price the Pro tier with a healthy gross margin.

**What I need answered:**
- Out of all chat attempts, what percentage actually produce a usable answer versus getting refused or failing?
- What is our average AI cost per *answered* question when we honestly include the wasted cost of refused and failed attempts? (Keep in mind that reading long documents into the model and generating answers don't cost the same—I need the real blended cost, not just a raw count of requests.)
- Is our refusal/failure rate low enough to launch paid plans, or are we leaking too much unpaid AI cost?

---

### 3. Chat Cost vs. the Rest of the Product
> **As the CEO,** I want to see how much of a notebook's total AI cost comes from Chat compared to uploading/processing documents and generating Studio outputs, so that I know whether pricing Chat alone protects our margins or whether we need to bundle limits across features.

**What I need answered:**
- Across active notebooks, what percentage of total AI spend is driven by Chat versus document ingestion and Studio generations?
- Are users triggering expensive background work or Studio artifacts without ever converting into heavy Chat users?

---

### 4. Is Chat Actually Sticky Enough to Paywall?
> **As the CEO,** I want to see what share of active notebooks actually adopt Chat—and whether users ask one throwaway test question or keep coming back for real work—so that I don't put a paywall on a feature that hasn't proven repeat value yet.

**What I need answered:**
- Of all notebooks that were opened or actively worked on during the promo, how many used Chat at least once?
- How many notebooks only tried a single question and stopped versus engaging in deeper, multi-question workflows?

---

### 5. Decision-Ready Executive Monetization Report
> **As the CEO,** I want a concise, readable Executive Report summarizing these KPIs—complete with clear pricing-readiness takeaways and honest callouts about data limitations from our short promo window—so that I can walk into our pricing meeting and make an informed decision without digging through raw logs or engineering tools.

**What "Done" looks like to me:**
- A standalone report artifact I can read in under 3 minutes.
- Concrete headline numbers for each question above, plus a clear "Ready to Price / Watchlist / Blocker" summary based on the observed data.
- Clear transparency about the time window and sample size (since this is early promo traffic, I want to know which numbers are directional versus statistically solid).