# AI cost engine

Use [AI costs](/ai) to compare Azure OpenAI models in Foundry and save an itemized quote.

## Currency and discounts

New quotes start in your preferred currency. Choosing another region sets the quote currency. Canada uses CAD, the UK uses GBP, the euro area uses EUR, Australia uses AUD, India uses INR and Japan uses JPY. Other regions default to USD. You can override the currency until you choose another region. Meridian requests rates for that region and currency from Azure. Missing rates leave the estimate incomplete.

Leave **MACC discount (%)** blank for retail pricing. If your agreement covers all modeled token charges, enter the negotiated percentage from 0 to 100 with up to two decimal places. For example, entering **35** reduces CAD 100 to CAD 65. The estimate applies the discount once after caching and Batch, including to embeddings. The page shows agreement savings separately from caching and Batch savings.

## How do I save an AI quote?

1. Select a workload, model and region. Set daily requests, days per month, prompt and answer sizes, cache percentage and Batch share. For document search, choose the embedding model and tokens per request. Choose **Custom value** for volumes such as 2,500 calls a day or 150 embedding tokens per request. Use **Refresh Azure prices** to review a change without losing your inputs.
2. Choose **Save quote** and enter a name. If you need to sign in, return in the same tab to review your selections.
3. Check the workspace, monthly cost and annual cost. Confirm **Save quote**. Meridian checks the required regional meters again. A rate change requires another review. Missing rates prevent a save.
4. Choose **Open saved quote** or **Download Excel**. The workbook includes a cost breakdown, token rates and workload assumptions.

Find the quote later in [Calculator estimates](/estimates). Existing quotes keep their original currency. You can [refresh Azure pricing](cost-modeling.md#refresh-azure-pricing) for a retail quote. Discounted quotes use the negotiated pricing permissions. A refresh can preview updated costs but cannot overwrite a negotiated quote. Save a new quote to change the discount.

## Calculation

```
requests a month = requests a day × days a month
weighted rate = (1 − batch share) × standard rate + batch share × batch rate
input    = requests × prompt tokens × (1 − cached share) ÷ 1M × weighted input rate
cached   = requests × prompt tokens × cached share       ÷ 1M × weighted cached rate
output   = requests × answer tokens                      ÷ 1M × weighted output rate
embedding= requests × embedding tokens                   ÷ 1M × embedding rate
monthly retail = input + cached + output + embedding
monthly net = monthly retail × (1 − discount percentage ÷ 100)
```

Rates are Microsoft retail list prices for **Global Standard** and **Global Batch** deployments, converted to a price per million tokens
(some meters are per 1K). Each model maps to exact meter names in `AI_MODELS`. The comparison fetches the Global
products together and caches prices for a day. Saving and refreshing request only the exact meters for that quote.

The comparison lists chat models with complete rates for the workload, cheapest first. The annual charge assumes twelve identical months. The [Batch API](https://learn.microsoft.com/en-us/azure/ai-services/openai/how-to/batch) share assumes the same average tokens per request for both deployments. Embeddings always use Global Standard prices. If the region lacks a required Batch meter, change the model or region or select **None** for Batch.

[Prompt caching](https://learn.microsoft.com/en-us/azure/ai-services/openai/how-to/prompt-caching) requires an identical prefix of at least 1,024 tokens. Enter the average share of input tokens served from cache across requests. Meridian disables caching for shorter prompts. For models without a separate cached Batch meter, the estimate budgets repeated Batch tokens at the regular Batch input price. The workbook lists both meter names and rates, the Batch share and the weighted rate. A refresh retains the previous quote if its inputs or prices cannot be verified.

## Workload presets

| Preset | Prompt | Answer | Cached | Batch | Embedding |
| --- | --- | --- | --- | --- | --- |
| Chat assistant | 1,500 | 400 | 30% | 0% | — |
| Search over documents (RAG) | 4,000 | 500 | 20% | 0% | 50 |
| Summarising documents | 8,000 | 600 | 10% | 50% | — |
| Agent or automation | 12,000 | 1,500 | 50% | 0% | — |
| Classifying or extracting | 600 | 60 | 0% | 30% | — |

## Not included

Provisioned throughput (PTU), regional and data zone deployments, fine-tuning and hosting,
audio and image models. Price those in the Azure Pricing Calculator.

## Practices shown on the page

1. Pick the smallest model that does the job; route only hard requests to a large model.
2. Keep prompts short and cap output tokens.
3. Put the fixed part of the prompt first so prompt caching applies.
4. Compare Batch rates for work that can accommodate the 24-hour processing target.
5. Give each app its own deployment and tokens-per-minute quota.
6. Watch token metrics per deployment in Azure Monitor and tag deployments for showback.
7. Reserve provisioned throughput only for steady, high volume.

Each links to the Microsoft Learn page in `src/lib/learn-links.ts`.
