# Studio template review

These examples came from local browser runs on synthetic data. They are unapproved demonstrations. No payment, credit, clinical, procurement or production action was taken. The examples used Qwen3.5-2B for optional prioritization. The rule checks still run without a model. An invalid priority order leaves the original order intact.

## What was compared

| Workflow | Studio today | Scope of comparison |
|---|---|---|
| [Deep research](https://github.com/SkyworkAI/DeepResearchAgent) | Three configurable searches, evidence ledger, referenced report and follow-ups | Tested with the same abstracts as Hugging Face smolagents. Skywork's full web agent and unrestricted browser research were not run. |
| [Commercial credit](https://github.com/aws-samples/sample-multi-agent-loan-processing) | Editable ratio checks, exposure and document evidence with analyst follow-up | Workflow review only. No AWS integration, bureau lookup or lending decision. |
| [Referral readiness](https://github.com/ncbi-nlp/TrialGPT) | Record-level administrative evidence, outstanding paperwork and capacity | Workflow review only. No medical eligibility matching or clinical trial ranking. |
| [Manufacturing](https://github.com/aws-samples/sample-agent-rca-smartmanuf) | Inspection, maintenance and planning exceptions with source and follow-up | Workflow review only. No live equipment or causal verification. |
| [Invoice reconciliation](https://github.com/bwcaputo/phase1-three-way-match) | Single-line comparison with dual price limits, quantity, duplicate and receipt checks | Compared directly with the pinned matching function on ten synthetic cases. Excludes vendor resolution, multi-line totals, Odoo and the hosted agent. |
| [Supplier qualification](https://github.com/jananichand/multi-agent-procurement-rag) | Single-bid policy, cost, service and delivery checks | Workflow review only. No multi-bid ranking, retrieval from enterprise systems or portal integration. |

## Reproduce the invoice comparison

In the Windows development checkout use the benchmark environment described in Studio-guide.md at .pilot-build/bench-env with Pydantic v2. Run **node benchmarks/invoice-benchmark.cjs**. The harness downloads the two pinned upstream Python modules on first use, verifies the file hashes and calls the reference matching function with synthetic orders, receipts and invoices. For Studio, the same raw values go through the template's calculator and the deployed workflow engine. The comparison maps upstream actions to human-review labels. Neither side sends a payment.


# Single-line invoice comparison

Studio against the [upstream matching function](https://github.com/bwcaputo/phase1-three-way-match/blob/a405843f867291de310ca163324dd5f4f8d777bb/src/match.py). Each run uses identical synthetic quantities and prices. This compares routing only. It excludes Odoo, document parsing and the hosted agent. All Studio drafts require human review.

| Synthetic case | Upstream | Studio | Agreement |
|---|---|---|---|
| Clean | approve | Checks clear | Yes |
| Within both limits | approve | Checks clear | Yes |
| Dollar limit only | approve | Checks clear | Yes |
| Percentage limit only | approve | Checks clear | Yes |
| Both limits exceeded | route_for_review | Price review | Yes |
| Duplicate | block | Hold for reconciliation | Yes |
| Missing receipt | block | Hold for reconciliation | Yes |
| Above received | block | Hold for reconciliation | Yes |
| Below received | block | Hold for reconciliation | Yes |
| Price and quantity | block | Hold for reconciliation | Yes |

Matched 10 of 10 routing outcomes.

---

# Studio and Hugging Face smolagents

What is the state of the art in LLM safety?

Both used Qwen3.5-2B Q4_K_M and the same indexed abstracts. Studio used 2 model calls. ToolCallingAgent 1.26.1 issued one request for evidence. Citation counts measure coverage only. Outputs are unverified.

## Studio

265 words, cited IDs ['1', '2', '3', '4', '5', '6']

The model did not return a usable cited answer. Showing abstract excerpts instead.

## Surveys

“To address this gap, this paper introduces, for the first time, the concept of "full-stack" safety to systematically consider safety issues throughout the entire process of LLM training, deployment, and eventual commercialization.” [1]

“Large Language Models (LLMs) are now commonplace in conversation applications.” [2]

## Recent research

“This can, at times, make it impossible to evaluate and compare attacks and defenses fairly, thereby slowing progress. … We systematically analyze the LLM safety evaluation pipeline, covering dataset curation, optimization strategies for automated red-teaming, response generation, and response evaluation using LLM judges.” [3]

“In this paper, we present AnswerCarefully, a dataset for promoting the safety of Japanese LLM outputs. … We show that using this dataset for instruction to fine-tune a Japanese LLM led to improved output safety without compromising the utility of general responses.” [4]

## Evaluations

“We find that only 39% of benchmark repositories can run without modification, only 16% provide flawless installation guides, and a mere 6% include ethical considerations despite containing potentially harmful content. … Analyzing adoption factors, we find that benchmark adoption correlates with author prominence and code runnability, but not with code quality standards such as Pylint score and maintainability, suggesting that the community's benchmark selection does not reward higher coding standards.” [5]

“To alleviate these problems, we introduce SafetyFlow, the first agent-flow system designed to automate the construction of LLM safety benchmarks. … We evaluate the safety of 49 advanced LLMs on our dataset and conduct extensive experiments to validate our efficacy and efficiency.” [6]



## smolagents

114 words, cited IDs ['1', '2', '3', '5', '6']

The state of the art in LLM safety is characterized by a comprehensive understanding of the entire LLM lifecycle, including data preparation, pre-training, post-training, deployment, and commercialization. Recent surveys like "A Comprehensive Survey in LLM(-Agent) Full Stack Safety" (ID 1) highlight the need for a holistic approach that addresses safety issues throughout the entire process. Other surveys cover specific aspects like attacks, defenses, and evaluations (ID 2), while evaluations face challenges like noise and inconsistency (ID 3). Safety benchmarks are also evolving, with recent work like SafetyFlow (ID 6) automating benchmark construction to reduce redundancy and time costs. However, there are still significant challenges in benchmark adoption, code quality, and ethical practices (ID 5).

## Sources

6 papers from OpenAlex. Based on indexed titles and available abstract text. Verify claims against the full papers.

[1] A Comprehensive Survey in LLM(-Agent) Full Stack Safety: Data, Training and Deployment (2025-04-22)
https://doi.org/10.48550/arxiv.2504.15585

[2] Attacks, Defenses and Evaluations for LLM Conversation Safety: A Survey (2024-01-01)
https://doi.org/10.18653/v1/2024.naacl-long.375

[3] LLM-Safety Evaluations Lack Robustness (2026-09-29)
https://doi.org/10.48550/arxiv.2503.02574

[4] AnswerCarefully: Creating a Dataset for LLM Safety in Japanese (2026-05-01)
https://doi.org/10.63317/289xxmwcworn

[5] Benchmark of Benchmarks: Unpacking Influence and Code Repository Quality in LLM Safety Benchmarks (2026-03-03)
https://doi.org/10.48550/arxiv.2603.04459

[6] SafetyFlow: An Agent-Flow System for Automated LLM Safety Benchmarking (2025-08-21)
https://doi.org/10.48550/arxiv.2508.15526

---

# Credit file exceptions · FIN101

4 for review · 1 matched · 3 specialists

For analyst review only. No credit decision.

## Suggested follow-up order · AI assisted

1. Portfolio risk · Request customer breakdown (item 3)
2. Cash flow · Request updated cash flow bridge (item 1)
3. File assurance · Collect signed statements (item 4)
4. Cash flow · Reconcile outstanding balances (item 2)

## Items to resolve

### 1. Coverage ratio · Cash flow
Recorded 1.08 · Expected >=1.25 · 0.17 below the limit
Source · Cash flow statement FIN101
Next · Request updated cash flow bridge
Follow-up · Controller reports a timing variance. Reconciliation is pending.

### 2. Leverage · Cash flow
Recorded 3.9 · Expected <=3.5 · 0.4 above the limit
Source · Debt schedule FIN101
Next · Reconcile outstanding balances
Follow-up · An equipment lease is absent from the ledger.

### 3. Largest buyer share (%) · Portfolio risk
Recorded 48 · Expected <=30 · 18 percentage points above the limit
Source · Receivables ledger FIN101
Next · Request customer breakdown
Follow-up · Two related accounts share a parent company.

### 4. Statements · File assurance
Recorded unsigned · Expected signed
Source · Document index FIN101
Next · Collect signed statements
Follow-up · Only a draft is on file.

## Matching records

- Ownership review · complete (expected complete) [Ownership register FIN101]

Draft for human review.

---

# Coordinator handoff · REF201

3 for review · 2 matched · 3 specialists

Administrative review only. No assessment of clinical eligibility.

## Suggested follow-up order · AI assisted

1. Consent records · Flag version discrepancy for the coordinator (item 1)
2. Referral file · Ask records staff to reconcile the transfer (item 2)
3. Site operations · Request a scheduling review (item 3)

## Items to resolve

### 1. Recorded form version · Consent records
Recorded v2 · Expected v3
Source · Consent log REF201
Next · Flag version discrepancy for the coordinator
Follow-up · Archive contains v2 only. Confirm the applicable version with staff.

### 2. Source report · Referral file
Recorded missing · Expected present
Source · Transfer manifest REF201
Next · Ask records staff to reconcile the transfer
Follow-up · Source report appears on the sender list but not in the received packet.

### 3. Open intake slots · Site operations
Recorded 0 · Expected >=1 · 1 below the limit
Source · Site calendar REF201
Next · Request a scheduling review
Follow-up · Next schedule has not been published.

## Matching records

- Signature recorded · yes (expected yes) [Document register REF201]
- Referral letter · present (expected present) [Intake index REF201]

Draft for human review.

---

# Quality investigation brief · LOT301

4 for review · 1 matched · 3 specialists

Observations require verification. No root cause or release decision is established.

## Suggested follow-up order · AI assisted

1. Quality inspection · Request quality engineer review (item 1)
2. Maintenance review · Escalate the record gap to maintenance (item 2)
3. Production planning · Flag scheduling shortfall (item 3)
4. Production planning · Request planner reconciliation (item 4)

## Items to resolve

### 1. Defect share (%) · Quality inspection
Recorded 4.6 · Expected <=1.5 · 3.1 percentage points above the limit
Source · Inspection log LOT301
Next · Request quality engineer review
Follow-up · Defects cluster in the second shift. Cause unconfirmed.

### 2. Calibration record · Maintenance review
Recorded expired · Expected current
Source · Asset register LOT301
Next · Escalate the record gap to maintenance
Follow-up · Work order WO42 remains open. No causal link established.

### 3. Spare capacity (units) · Production planning
Recorded 60 · Expected >=180 · 120 below the limit
Source · Planning snapshot LOT301
Next · Flag scheduling shortfall
Follow-up · Alternate line availability requires planner confirmation.

### 4. Schedule conflict · Production planning
Recorded yes · Expected no
Source · Shift roster LOT301
Next · Request planner reconciliation
Follow-up · An existing booking overlaps the proposed slot.

## Matching records

- Traceability · complete (expected complete) [Batch index LOT301]

Draft for human review.

---

# Invoice reconciliation · INV401

5 for review · 1 matched · 3 specialists

Suggested routing · Hold for reconciliation. Human review required.

Review only. No payment is authorized.

## Items to resolve

### 1. Duplicate found · Document checks
Recorded yes · Expected no
Source · Invoice register INV401
Next · Investigate the matching invoice
Follow-up · A previous posting uses the same vendor and invoice number.

### 2. Receipt recorded · Receiving
Recorded no · Expected yes
Source · Goods receipt INV401
Next · Request the receiving record
Follow-up · No receipt has been linked.

### 3. Quantity gap (units) · Receiving
Recorded 8 · Expected <=0 · 8 above the limit
Source · Invoice and receipt INV401
Next · Reconcile excess units
Follow-up · Eight units await confirmation.

### 4. Price variance (%) · Pricing
Recorded 6 · Expected <=2 · 4 percentage points above the limit
Source · Purchase order and invoice INV401
Next · Confirm the agreed price
Follow-up · An amended quotation has not been signed.

### 5. Unit price gap (USD) · Pricing
Recorded 6 · Expected <=5 · 1 above the limit
Source · Order and invoice prices INV401
Next · Verify the price difference
Follow-up · Verify any signed amendments.

## Matching records

- Order reference · matched (expected matched) [Purchase order INV401]

AI ordering unavailable. Items are in workflow order.

Draft for human review.

---

# Supplier qualification brief · BID501

3 for review · 2 matched · 3 specialists

Review only. No supplier selection.

## Suggested follow-up order · AI assisted

1. Policy review · Collect the signed statement (item 3)
2. Operations · Check the promised delivery date (item 2)
3. Commercial review · Request a revised quotation (item 1)

## Items to resolve

### 1. First-year cost · Commercial review
Recorded 55000 · Expected <=50000 · 5000 above the limit
Source · Pricing schedule BID501
Next · Request a revised quotation
Follow-up · Onboarding is billed separately.

### 2. Lead time (days) · Operations
Recorded 24 · Expected <=14 · 10 above the limit
Source · Delivery plan BID501
Next · Check the promised delivery date
Follow-up · The plan excludes shipping time.

### 3. Security statement · Policy review
Recorded missing · Expected present
Source · Vendor questionnaire BID501
Next · Collect the signed statement
Follow-up · The supplier provided only a draft.

## Matching records

- Support hours per day · 24 (expected >=16) [Service schedule BID501]
- Insurance certificate · present (expected present) [Insurance file BID501]

Draft for human review.