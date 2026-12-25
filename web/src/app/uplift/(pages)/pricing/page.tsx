import "~/styles/uplift/accounts.css";
import { PRICING_COMPARISON, PRICING_QUESTIONS } from "~/app/pricing/pricing-copy";
import { PricingPlans } from "~/@/components/uplift/accounts/pricing-plans";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Disclosure, Section } from "~/@/components/uplift/primitives";
import { PLANS } from "~/@/config/pricing";

/** `/pricing` in the uplift. The current one is app/pricing/page.tsx. */
export { metadata } from "~/app/pricing/page";

export default function PricingPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        kicker="Pricing"
        title="Free to look. Premium to act."
        lead={`${PLANS.premium.name} adds AI chat, unlimited exports and short-interest alerts by email.`}
        art="pro"
      />
      <PricingPlans />

      <Section id="pricing-comparison-heading" title={`Compare Free and ${PLANS.premium.name}`}>
        <div className="sh-table-wrap">
          <table className="sh-table sh-plan-compare">
            <thead>
              <tr>
                <th scope="col">Capability</th>
                <th scope="col">{PLANS.free.name}</th>
                <th scope="col">{PLANS.premium.name}</th>
              </tr>
            </thead>
            <tbody>
              {PRICING_COMPARISON.map((row) => (
                <tr key={row.capability}>
                  <th scope="row">{row.capability}</th>
                  <td>{row.free}</td>
                  <td>{row.premium}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="pricing-faq-heading" title="Billing and data questions">
        <div>
          {PRICING_QUESTIONS.map(({ question, answer }) => (
            <Disclosure key={question} title={question}>
              <p>{answer}</p>
            </Disclosure>
          ))}
        </div>
      </Section>
    </main>
  );
}
