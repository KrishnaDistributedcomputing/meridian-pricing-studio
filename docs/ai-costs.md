# AI cost engine

Code: `src/lib/ai/cost.ts` (engine), `src/components/ai-costs.tsx` (page `/ai`), price lookup `GET /api/ai/prices?region=&currency=`.
Tests: `src/lib/ai/cost.test.ts`.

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

The same workload is priced on every chat model and listed cheapest first.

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
