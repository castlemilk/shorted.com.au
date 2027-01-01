import type { ReactNode } from "react";
import { HOMEPAGE_FAQS } from "~/@/components/home/homepage-faq";
import { FAQStructuredData } from "~/@/components/seo/enhanced-structured-data";
import { cx } from "../format";
import { Disclosure, TextLink } from "../primitives";

/** Where an answer goes on, by its question in HOMEPAGE_FAQS. */
const MORE: Record<string, ReactNode> = {
  "What is short interest?": (
    <p>
      More words of the trade are in the <TextLink href="/glossary">short selling glossary</TextLink>.
    </p>
  ),
  "How recent is ASIC short position data?": (
    <p>
      What changed each week is in the{" "}
      <TextLink href="/reports/weekly">weekly ASX short selling reports</TextLink>.
    </p>
  ),
};

/** The questions of the current home page, in its words, and where its data comes from. */
export function HomeQuestions({ wide }: { wide?: boolean }) {
  return (
    <section className={cx("sh-at-tile sh-ask", wide && "is-wide")} aria-labelledby="questions">
      <FAQStructuredData
        faqs={HOMEPAGE_FAQS.map(({ question, answer }) => ({ question, answer }))}
      />
      <h2 id="questions">Common questions</h2>
      <div>
        {HOMEPAGE_FAQS.map(({ question, answer, guide }) => (
          <Disclosure key={question} title={<h3>{question}</h3>}>
            <p>{answer}</p>
            {MORE[question]}
            {guide && (
              <p>
                <TextLink href={guide}>Read the full guide to shorting the ASX</TextLink>
              </p>
            )}
          </Disclosure>
        ))}
        <Disclosure title={<h3>Where does the data come from?</h3>}>
          <p>
            All short position data is sourced directly from ASIC (Australian Securities and
            Investments Commission) daily reports. We track over 4,500 ASX-listed securities with
            historical data from 2010 to present: the{" "}
            <TextLink href="/top">top 100 short positions on the ASX</TextLink>, the{" "}
            <TextLink href="/shorts">full list</TextLink>,{" "}
            <TextLink href="/scans">daily short interest scans</TextLink> and{" "}
            <TextLink href="/statistics">short selling statistics</TextLink>.
          </p>
        </Disclosure>
        <p className="sh-at-more">
          <TextLink href="/learn">Learn how short selling works</TextLink>. Also here:{" "}
          <TextLink href="/strategies">strategies</TextLink>,{" "}
          <TextLink href="/economy">the economy</TextLink> and{" "}
          <TextLink href="/housing">house prices</TextLink>.
        </p>
      </div>
    </section>
  );
}
