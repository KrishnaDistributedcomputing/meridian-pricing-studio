import { Money } from "./ui";
import { SITE_URL } from "@/lib/agent/site";
import { costModels } from "@/lib/cost-models/catalog";
import { workloadReview } from "@/lib/cost-models/review";
import { JsonLd } from "./json-ld";
import { ModelExplorer } from "./model-explorer";
import s from "./pricing-mandate.module.css";

function PricingMandate() {
  return (
    <details className={s.mandate}>
      <summary>Our pricing mandate <span>Every charge should be verifiable.</span></summary>
      <div className={s.body}>
        <div>
          <h3 id="pricing-mandate">Price consistency and transparency over price purity.</h3>
          <p>A buyer should be able to reproduce a quote, explain what changed and decide whether the result is worth the cost.</p>
          <h4>When can we charge for an outcome?</h4>
          <p>Only when the provider controls every material step and both sides can verify success using the same rule every time. Agree on the scope, quality threshold, exceptions and dispute process before setting a price.</p>
          <p>For example, a support team can count one approved reply delivered per eligible ticket. Exclude duplicate sends, retries and escalations. A delivered reply and a resolved issue are different outcomes.</p>
          <h4>When should we charge for usage?</h4>
          <p>General-purpose AI handles tasks of very different complexity. Show input, cached input and output tokens separately, with each rate and any Batch discount. Apply the same discipline to VM hours, storage and data transfer.</p>
        </div>
        <div>
          <h4>What should a quote show?</h4>
          <p>Identify the source, date, currency, region and SKU. Show units, quantities, rates, pricing tiers, commitments and exclusions. Separate recurring costs from upfront payments. Flag missing prices and review changes before saving.</p>
          <div className={s.example}>
            <strong>Example AI bill</strong>
            <small>Illustrative USD rates per million tokens</small>
            <dl>
              <div><dt>Uncached input · 1M × <Money value={2.00} currency="USD" digits={2} /></dt><dd><Money value={2.00} currency="USD" digits={2} /></dd></div>
              <div><dt>Cached input · 0.5M × <Money value={0.50} currency="USD" digits={2} /></dt><dd><Money value={0.25} currency="USD" digits={2} /></dd></div>
              <div><dt>Output · 0.25M × <Money value={6.00} currency="USD" digits={2} /></dt><dd><Money value={1.50} currency="USD" digits={2} /></dd></div>
              <div><dt>Total for this workload</dt><dd><Money value={3.75} currency="USD" digits={2} /></dd></div>
            </dl>
            <p>For 75 verified replies, that works out to <Money value={0.05} currency="USD" digits={2} /> per reply. Use that figure to compare value. The bill is based on measured tokens.</p>
          </div>
        </div>
      </div>
    </details>
  );
}

export function LandingCostModels() {
  return (
    <section id="cost-models" aria-labelledby="cost-models-heading">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", "@id": SITE_URL + "/#cost-models",
        name: "Azure cost models", numberOfItems: costModels.length,
        itemListElement: costModels.map((model, index) => ({
          "@type": "ListItem", position: index + 1, name: model.title,
          description: model.purpose, url: SITE_URL + "/?model=" + model.id + "#cost-models",
        })),
      }} />
      <ModelExplorer models={costModels.map(model => ({ ...model, review: workloadReview(model.id) }))}><PricingMandate /></ModelExplorer>
    </section>
  );
}
