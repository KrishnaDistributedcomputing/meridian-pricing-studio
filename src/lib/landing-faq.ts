// Shared by the visible homepage and its structured data.
export const LANDING_FAQ = [
  {
    question: "What is Meridian?",
    answer: "Meridian is an independent Azure pricing and FinOps studio from AzureTools.wiki. You can explore Azure architectures, compare costs and turn a design into an itemized estimate for your team.",
  },
  {
    question: "What can I use without signing in?",
    answer: "You can browse architectures, look up Azure service prices, compare virtual machines and estimate AI token costs. Sign in to work with private estimates, upload workbooks and share customer quotes.",
  },
  {
    question: "Where do the Azure prices come from?",
    answer: "Meridian uses Microsoft’s Azure Retail Prices API for list prices. Architecture examples use sample budgets until you request pricing. Your bill can differ because of usage, agreement terms, taxes and price changes.",
  },
  {
    question: "Can I refresh an existing Azure Pricing Calculator estimate?",
    answer: "Yes. Open the latest editable, itemized estimate and select Refresh Azure pricing. Compare saved and proposed costs before saving a new version. Unmatched lines keep their saved amounts. For negotiated rates, upload a new calculator export.",
  },
  {
    question: "Can I save an Azure OpenAI quote?",
    answer: "Yes. Choose the workload and model in AI costs, select Save quote, and confirm the name and price. Open the quote in Calculator estimates or download its Excel workbook with the workload assumptions.",
  },
  {
    question: "How do I compare pay-as-you-go rates with reservations?",
    answer: "Choose a VM size and region, then compare the available pay-as-you-go, reservation and savings plan rates. In a what-if sheet, adjust the hours you expect to run and check the monthly and upfront costs before choosing a term.",
  },
  {
    question: "What can I share with a customer?",
    answer: "Send a public design link to explain the architecture. To share actual costs, create a read-only quote link from a what-if sheet. Anyone with that link can view the quote until you revoke it or it expires after 90 days.",
  },
];
