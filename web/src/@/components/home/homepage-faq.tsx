import Link from "next/link";
import { sectionTitle } from "~/@/lib/typography";
import { FAQStructuredData } from "~/@/components/seo/enhanced-structured-data";
import { Disclosure } from "~/@/components/ui/disclosure";

import { ASIC_DELAY, SHORT_INTEREST_CONTEXT } from "~/@/lib/stocks/short-explanations";

// The visible answer and FAQPage markup always use the same text.
export const HOMEPAGE_FAQS: Array<{
  question: string;
  answer: string;
  guide?: string;
}> = [
  {
    question: "Is short selling legal in Australia?",
    answer:
      "Australia permits covered short selling subject to ASIC rules. Reporting obligations and exemptions depend on the transaction.",
  },
  {
    question: "What is short interest?",
    answer: SHORT_INTEREST_CONTEXT,
  },
  {
    question: "How recent is ASIC short position data?",
    answer: ASIC_DELAY,
  },
  {
    question: "How do you short a stock on the ASX?",
    answer:
      "In a covered short sale, an investor borrows shares through a broker, sells them and buys shares back later to return to the lender. A price rise can lead to unlimited losses.",
    guide: "/learn/how-to-short-the-asx",
  },
];

export function HomepageFaq() {
  return (
    <section className="container mx-auto px-4 py-6">
      <FAQStructuredData
        faqs={HOMEPAGE_FAQS.map(({ question, answer }) => ({ question, answer }))}
      />
      <h2 className={sectionTitle}>
        Short selling on the ASX: common questions
      </h2>
      {/* Native <details> accordion: answers stay in the server-rendered HTML
          (so the visible copy still backs the FAQPage schema above) while the
          page reads as four questions rather than four paragraphs. */}
      <div className="mt-4 rounded-lg border border-border/60 px-4">
        {HOMEPAGE_FAQS.map((faq, i) => (
          <Disclosure
            key={faq.question}
            defaultOpen={i === 0}
            title={
              <h3 className="text-sm font-semibold text-foreground">
                {faq.question}
              </h3>
            }
          >
            <p>{faq.answer}</p>
            {faq.guide && (
              <Link href={faq.guide} className="underline underline-offset-4 hover:text-foreground">
                Read the full guide to shorting the ASX
              </Link>
            )}
          </Disclosure>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        More answers in the{" "}
        <Link
          href="/faq"
          className="underline underline-offset-4 hover:text-foreground"
        >
          short selling FAQ
        </Link>
        , or work through the{" "}
        <Link
          href="/learn"
          className="underline underline-offset-4 hover:text-foreground"
        >
          short selling guides in Learn
        </Link>
        .
      </p>
    </section>
  );
}
