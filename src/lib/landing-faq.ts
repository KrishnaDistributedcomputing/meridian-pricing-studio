// Shared by the visible homepage and its structured data.
export const LANDING_FAQ = [
  {
    question: "What is Meridian?",
    answer: "Meridian is an independent Azure pricing and FinOps studio from AzureTools.wiki. You can explore Azure architectures, compare costs and turn a design into an itemized estimate for your team.",
  },
  {
    question: "What can I use without signing in?",
    answer: "You can customize a cost model, browse architectures, look up Azure service prices, compare virtual machines and estimate AI token costs. Sign in to save or share quotes and upload workbooks.",
  },
  {
    question: "Where do the Azure prices come from?",
    answer: "Meridian uses Microsoft’s Azure Retail Prices API. The homepage diagram and 55 architecture pages start with Dec 20–21, 2026 snapshots in USD and update when retail rates load. Meridian can reuse rates for up to six hours. Choose Refresh prices for a new lookup. Your bill depends on usage, agreement terms and taxes.",
  },
  {
    question: "How do I customize and save an Azure cost model?",
    answer: "Open a workload, check its regions and change the quantities. Review the monthly, annual and upfront charges, name the quote and select Save quote. Sign in to save it privately. Saving alone creates no public link.",
  },
  {
    question: "Can Meridian refresh prices in an Azure Pricing Calculator Excel export?",
    answer: "No. The workbook records prices at export time. Update the estimate in Azure Pricing Calculator, select your agreement if applicable and export a new Excel file. In Calculator estimates, choose Upload new version. Review the changes before saving and compare saved versions under Versions.",
  },
  {
    question: "Can I save an Azure OpenAI quote?",
    answer: "Yes. Choose the workload and model in AI costs, select Save quote, and confirm the name and price. Open the quote in Calculator estimates or download its Excel workbook with the workload assumptions.",
  },
  {
    question: "How do I compare pay-as-you-go rates with reservations?",
    answer: "Choose a VM size and region, then compare the available pay-as-you-go, reservation and savings plan rates. In a quote, adjust the hours you expect to run and check the monthly and upfront costs before choosing a term.",
  },
  {
    question: "What can I share with a customer?",
    answer: "Send a public design link to explain the architecture. To share your customized costs, choose Share quote, confirm access and copy the read-only link. Anyone with it can see the saved sheet and later edits until you revoke the link or it expires after 90 days.",
  },
];
