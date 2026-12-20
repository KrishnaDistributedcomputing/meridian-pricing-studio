# AI cost engine

Use [AI costs](/ai) to estimate Azure OpenAI token charges in USD, compare models and save an itemized quote.

## How do I save an AI quote?

1. Select a workload, model and region. Set daily requests, days per month, prompt and answer sizes, cache percentage and Batch share. For document search, choose the embedding model too.
2. Choose **Save quote** and enter a name. If you need to sign in, return in the same tab to review your selections.
3. Check the workspace, monthly cost and annual cost. Confirm **Save quote**. Meridian checks the required regional meters again. A rate change requires another review. Missing rates prevent a save.
4. Choose **Open saved quote** or **Download Excel**. The workbook includes a cost breakdown, token rates and workload assumptions.

Find the quote later in [Calculator estimates](/estimates). To check prices for the same workload, open its latest version and [refresh Azure pricing](cost-modeling.md#refresh-azure-pricing). Saving a changed quote creates a new version.

## Calculation

```
requests a month = requests a day × days a month
input    = requests × prompt tokens × (1 − cached share) ÷ 1M × input rate     × batch factor
cached   = requests × prompt tokens × cached share       ÷ 1M × cached rate    × batch factor
output   = requests × answer tokens                      ÷ 1M × output rate    × batch factor
embedding= requests × embedding tokens                   ÷ 1M × embedding rate
batch factor = 1 − batch share × 0.5
```

Rates are Microsoft retail list prices for **Global Standard** deployments, converted to a price per million tokens
(some meters are per 1K). Each model maps to exact meter names in `AI_MODELS`. The lookup asks for a few meters at a
time because the price service refuses long filters, and caches answers for a day.

The comparison lists chat models with complete rates for the workload, cheapest first. The annual charge assumes twelve identical months. Batch savings apply to the selected share of chat tokens. Embeddings are priced separately.

## Workload presets

| Preset | Prompt | Answer | Cached | Batch | Embedding |
| --- | --- | --- | --- | --- | --- |
| Chat assistant | 1,500 | 400 | 30% | 0% | — |
| Search over documents (RAG) | 4,000 | 500 | 20% | 0% | 50 |
| Summarising documents | 8,000 | 600 | 10% | 50% | — |
| Agent or automation | 12,000 | 1,500 | 50% | 0% | — |
| Classifying or extracting | 600 | 60 | 40% | 30% | — |

## Not included

Agreement discounts, provisioned throughput (PTU), regional and data zone deployments, fine-tuning and hosting,
audio and image models. Price those in the Azure Pricing Calculator.

## Practices shown on the page

1. Pick the smallest model that does the job; route only hard requests to a large model.
2. Keep prompts short and cap output tokens.
3. Put the fixed part of the prompt first so prompt caching applies.
4. Use the Batch API for work that can wait up to 24 hours (half price).
5. Give each app its own deployment and tokens-per-minute quota.
6. Watch token metrics per deployment in Azure Monitor and tag deployments for showback.
7. Reserve provisioned throughput only for steady, high volume.

Each links to the Microsoft Learn page in `src/lib/learn-links.ts`.
