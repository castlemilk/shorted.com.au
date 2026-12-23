import React from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { siteConfig } from '~/@/config/site';
import { apiDocsMetadata } from '../../docs-metadata';
import { CLIENT_GUIDES, langForHighlight } from './client-guides';

const SUPPORTED_LANGUAGES = Object.keys(CLIENT_GUIDES);

export async function generateStaticParams() {
  return SUPPORTED_LANGUAGES.map((language) => ({ language }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ language: string }>;
}): Promise<Metadata> {
  const { language } = await params;
  const guide = CLIENT_GUIDES[language];
  if (!guide) return {};

  return apiDocsMetadata({
    title: `${guide.name} Client Guide — ASX Short Data API`,
    description: `How to use the Shorted API with ${guide.name}. Includes authentication, code examples, and error handling.`,
    canonical: `${siteConfig.url}/docs/api/clients/${language}`,
  });
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  return (
    <div className="relative">
      <pre className="bg-muted border border-border rounded-lg p-4 overflow-x-auto">
        <code className={`text-sm text-foreground language-${language}`}>
          {code}
        </code>
      </pre>
    </div>
  );
}

export default async function ClientGuidePage({
  params,
}: {
  params: Promise<{ language: string }>;
}) {
  const { language } = await params;
  const guide = CLIENT_GUIDES[language];

  if (!guide) {
    notFound();
  }

  const lang = langForHighlight(language);

  return (
    <div className="container max-w-4xl py-10 space-y-12">
      <div className="space-y-4">
        <Link
          href="/docs/api#client-guides"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to API docs
        </Link>
        <h1 className="text-4xl font-extrabold tracking-tight">
          {guide.name} Client Guide
        </h1>
        <p className="text-xl text-muted-foreground">{guide.description}</p>
      </div>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">Prerequisites</h2>
        <ul className="list-disc list-inside text-muted-foreground space-y-1">
          {guide.prerequisites.map((prereq, i) => (
            <li key={i}>{prereq}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">Authentication</h2>
        <p className="text-muted-foreground">
          Include your API key in the <code className="text-xs bg-muted px-1 py-0.5 rounded">Authorization</code> header
          as a Bearer token. Section 13 of the terms of use requires a valid token for programmatic access.
        </p>
        <CodeBlock code={guide.authExample} language={lang} />
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">
          Example: Get Top Shorted Stocks
        </h2>
        <p className="text-muted-foreground">
          Retrieve the most heavily shorted stocks on the ASX, sorted by short
          interest percentage.
        </p>
        <CodeBlock code={guide.getTopShortsExample} language={lang} />
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">
          Example: Get Stock Details
        </h2>
        <p className="text-muted-foreground">
          Fetch detailed information about a specific stock by its ASX code.
        </p>
        <CodeBlock code={guide.getStockExample} language={lang} />
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold tracking-tight">Error Handling</h2>
        <p className="text-muted-foreground">
          The API returns standard HTTP status codes. Rate limited requests return{' '}
          <code className="text-xs bg-muted px-1 py-0.5 rounded">429</code> with
          a <code className="text-xs bg-muted px-1 py-0.5 rounded">Retry-After</code> header.
          Always check the response status before parsing the body.
        </p>
        <CodeBlock code={guide.errorHandlingExample} language={lang} />
      </section>

      <section className="space-y-4 border-t pt-8">
        <h2 className="text-2xl font-bold tracking-tight">All Endpoints</h2>
        <p className="text-muted-foreground">
          See the{' '}
          <Link href="/docs/api" className="text-primary hover:underline">
            full API reference
          </Link>{' '}
          for all available endpoints, request/response schemas, and the interactive
          &quot;Try It&quot; panel.
        </p>
      </section>
    </div>
  );
}
