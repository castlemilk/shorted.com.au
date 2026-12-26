import { type Metadata } from "next";
import { pageTitle } from "~/@/lib/typography";
import Link from "next/link";
import { GraduationCap, Clock, ChevronRight, BookOpen } from "lucide-react";
import { siteConfig } from "~/@/config/site";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { Badge } from "~/@/components/ui/badge";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { articles } from "./articles";

export const metadata: Metadata = {
  title: "Learn Short Selling on the ASX — Free Guides",
  description:
    "Free educational guides on ASX short selling. Learn about ASIC reporting, T+4 delay, short squeezes, and how to read short interest data. Beginner to advanced tutorials.",
  keywords: [
    "learn short selling",
    "short selling guide",
    "ASX short selling tutorial",
    "ASIC short position guide",
    "how to read short interest",
    "short squeeze explained",
    "T+4 delay explained",
    "Australian short selling education",
  ],
  openGraph: {
    title: "Learn Short Selling | Educational Guides & Tutorials",
    description:
      "Free educational guides on ASX short selling for beginners to advanced investors.",
    url: `${siteConfig.url}/learn`,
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
    title: "Learn Short Selling | Educational Guides & Tutorials",
    description:
      "Free educational guides on ASX short selling.",
  },
  alternates: {
    canonical: `${siteConfig.url}/learn`,
  },
};

const breadcrumbs = [
  { name: "Home", url: siteConfig.url },
  { name: "Learn", url: `${siteConfig.url}/learn` },
];

const levelColors = {
  Beginner: "bg-secondary/15 text-secondary-foreground dark:text-secondary border-secondary/40",
  Intermediate: "bg-primary/10 text-primary border-primary/30",
  Advanced: "bg-accent/15 text-accent border-accent/40",
};

export default function LearnIndexPage() {
  return (
    <DashboardLayout>
      <BreadcrumbListSchema items={breadcrumbs} />
      <LLMMeta
        title="Learn Short Selling - Educational Guides & Tutorials"
        description="Free educational guides on ASX short selling. Learn about ASIC reporting, T+4 delay, short squeezes, and how to read short interest data."
        keywords={[
          "learn short selling",
          "short selling guide",
          "ASX short selling tutorial",
          "ASIC short position guide",
        ]}
        dataSource="ASIC"
        dataFrequency="static"
      />

      <div className="space-y-8">
        {/* Hero Section */}
        <section className="relative border-b border-border/40 pb-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-3 bg-primary/10 rounded-lg">
              <GraduationCap className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h1 className={pageTitle}>
                Learn Short Selling
              </h1>
              <p className="text-muted-foreground mt-1">
                Free educational guides for ASX investors
              </p>
            </div>
          </div>
          <p className="text-muted-foreground text-lg max-w-2xl">
            Whether you&apos;re new to short selling or looking to deepen your understanding,
            our educational content covers everything from basics to advanced strategies.
          </p>
        </section>

        {/* Quick Stats */}
        <section className="grid grid-cols-3 gap-4">
          <div className="text-center p-4 rounded-lg border border-border/60 bg-card/50">
            <div className="text-2xl font-bold text-primary">{articles.length}</div>
            <div className="text-sm text-muted-foreground">Guides</div>
          </div>
          <div className="text-center p-4 rounded-lg border border-border/60 bg-card/50">
            <div className="text-2xl font-bold text-primary">
              {articles.filter((a) => a.level === "Beginner").length}
            </div>
            <div className="text-sm text-muted-foreground">Beginner</div>
          </div>
          <div className="text-center p-4 rounded-lg border border-border/60 bg-card/50">
            <div className="text-2xl font-bold text-primary">Free</div>
            <div className="text-sm text-muted-foreground">Always</div>
          </div>
        </section>

        {/* Articles Grid */}
        <section>
          <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" />
            All Guides
          </h2>
          <div className="grid gap-4">
            {articles.map((article) => (
              <Link key={article.slug} href={`/learn/${article.slug}`} className="group">
                <Card className="h-full hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge
                            variant="outline"
                            className={levelColors[article.level as keyof typeof levelColors]}
                          >
                            {article.level}
                          </Badge>
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {article.readTime}
                          </span>
                        </div>
                        <CardTitle className="text-lg group-hover:text-primary transition-colors">
                          {article.title}
                        </CardTitle>
                        <CardDescription className="mt-2">
                          {article.description}
                        </CardDescription>
                      </div>
                      <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors flex-shrink-0 mt-1" />
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-wrap gap-1">
                      {article.topics.map((topic) => (
                        <span
                          key={topic}
                          className="text-xs px-2 py-1 rounded bg-muted text-muted-foreground"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </section>

        {/* Related Resources */}
        <section className="mt-12 pt-8 border-t border-border/40">
          <h2 className="text-lg font-semibold mb-4">Related Resources</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Link href="/glossary">
              <Card className="hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <BookOpen className="h-5 w-5 text-primary" />
                    <div>
                      <div className="font-medium">Short Selling Glossary</div>
                      <div className="text-sm text-muted-foreground">
                        Key terms and definitions
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto" />
                  </div>
                </CardContent>
              </Card>
            </Link>
            <Link href="/top">
              <Card className="hover:shadow-md transition-[box-shadow,border-color] duration-200 ease-out hover:border-primary/50">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-3">
                    <GraduationCap className="h-5 w-5 text-primary" />
                    <div>
                      <div className="font-medium">Top 100 Shorted Stocks</div>
                      <div className="text-sm text-muted-foreground">
                        Apply your knowledge
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
