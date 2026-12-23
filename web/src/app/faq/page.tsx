import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import Link from "next/link";
import {
  CircleQuestionMark,
  ExternalLink,
  BookOpen,
  TrendingDown,
} from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "~/@/components/ui/accordion";
import { Badge } from "~/@/components/ui/badge";
import { BreadcrumbListSchema, FAQStructuredData } from "~/@/components/seo/enhanced-structured-data";
import { faqCategories } from "./questions";

export const metadata: Metadata = {
  title: "Frequently Asked Questions | Short Selling & ASIC Data",
  description:
    "Get answers to common questions about ASX short selling, ASIC short position data, T+4 delay, short squeezes, and how to use Shorted.com.au to track short interest.",
  keywords: [
    "short selling FAQ",
    "ASIC short position questions",
    "ASX short interest FAQ",
    "short selling help",
    "T+4 delay explained",
    "short squeeze questions",
    "Shorted.com.au help",
    "Australian short selling guide",
  ],
  openGraph: {
    title: "Frequently Asked Questions | Short Selling & ASIC Data",
    description:
      "Get answers to common questions about ASX short selling and ASIC data.",
    url: `${siteConfig.url}/faq`,
    siteName: siteConfig.name,
    type: "website",
    locale: "en_AU",
    // No `images` key: this route ships its own opengraph-image.tsx and an
    // explicit `images` here would SHADOW the file convention.
  },
  twitter: {
    site: "@shorted___",
    creator: "@shorted___",
    card: "summary_large_image",
    title: "Frequently Asked Questions | Short Selling & ASIC Data",
    description:
      "Get answers to common questions about ASX short selling and ASIC data.",
  },
  alternates: {
    canonical: `${siteConfig.url}/faq`,
  },
};

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "FAQ", url: `${siteConfig.url}/faq` },
];

export default function FAQPage() {
  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <FAQStructuredData
        faqs={faqCategories.flatMap((category) => category.faqs)}
      />

      <div className="space-y-8">
        {/* Hero Section */}
        <section className="relative border-b border-border/40 pb-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 bg-primary/10 rounded-lg">
              <CircleQuestionMark className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h1 className={pageTitle}>
                Frequently Asked Questions
              </h1>
              <p className="text-muted-foreground mt-1">
                Everything you need to know about short selling and Shorted.com.au
              </p>
            </div>
          </div>
          <p className="text-muted-foreground text-lg max-w-2xl">
            Find answers to common questions about ASX short selling, ASIC short position data,
            and how to use our platform effectively.
          </p>
        </section>

        {/* Quick Navigation */}
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {faqCategories.map((category) => {
            const Icon = category.icon;
            return (
              <a
                key={category.id}
                href={`#${category.id}`}
                className="flex flex-col items-center gap-2 p-4 rounded-lg border border-border/60 hover:border-primary/50 hover:bg-muted/50 transition-colors duration-200 ease-out text-center"
              >
                <Icon className="h-5 w-5 text-primary" />
                <span className="text-sm font-medium">{category.title}</span>
              </a>
            );
          })}
        </section>

        {/* FAQ Categories */}
        {faqCategories.map((category) => {
          const Icon = category.icon;
          return (
            <section
              key={category.id}
              id={category.id}
              className="scroll-mt-20"
            >
              <Card>
                <CardHeader className="pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-lg">
                      <Icon className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <CardTitle className="text-xl">{category.title}</CardTitle>
                      <p className="text-sm text-muted-foreground mt-1">
                        {category.description}
                      </p>
                    </div>
                    <Badge variant="secondary" className="ml-auto">
                      {category.faqs.length} questions
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <Accordion type="single" collapsible className="w-full">
                    {category.faqs.map((faq, index) => (
                      <AccordionItem key={index} value={`${category.id}-${index}`}>
                        <AccordionTrigger className="text-left hover:no-underline">
                          <span className="font-medium">{faq.question}</span>
                        </AccordionTrigger>
                        <AccordionContent className="text-muted-foreground leading-relaxed">
                          {faq.answer}
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                </CardContent>
              </Card>
            </section>
          );
        })}

        {/* Related Resources */}
        <section className="mt-12 pt-8 border-t border-border/40">
          <h2 className="text-xl font-semibold mb-4">Still Have Questions?</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link href="/learn">
              <Card className="h-full hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                <CardContent className="pt-6">
                  <div className="flex items-start gap-3">
                    <BookOpen className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">Educational Guides</div>
                      <div className="text-sm text-muted-foreground mt-1">
                        In-depth tutorials on short selling concepts
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
            <Link href="/glossary">
              <Card className="h-full hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                <CardContent className="pt-6">
                  <div className="flex items-start gap-3">
                    <TrendingDown className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">Glossary</div>
                      <div className="text-sm text-muted-foreground mt-1">
                        Key terms and definitions explained
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
            <Link href="/about">
              <Card className="h-full hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                <CardContent className="pt-6">
                  <div className="flex items-start gap-3">
                    <ExternalLink className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">About Us</div>
                      <div className="text-sm text-muted-foreground mt-1">
                        Learn more about Shorted.com.au
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          </div>
        </section>

        {/* Contact CTA */}
        <section className="bg-muted/30 rounded-lg p-6 text-center">
          <h3 className="font-semibold text-lg mb-2">Can&apos;t find what you&apos;re looking for?</h3>
          <p className="text-sm text-muted-foreground mb-4">
            We&apos;re constantly improving our FAQ. If you have a question that isn&apos;t answered here,
            let us know and we&apos;ll add it.
          </p>
          <a
            href={`mailto:${siteConfig.contact.email}`}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Contact Us
          </a>
        </section>
      </div>
    </DashboardLayout>
  );
}
