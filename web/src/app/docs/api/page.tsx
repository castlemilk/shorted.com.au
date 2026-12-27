import React from 'react';
import type { Metadata } from 'next';
import { parseOpenAPISpec } from '~/lib/openapi/parser';
import { summarizePublicSurface } from '~/lib/openapi/public-surface';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '~/@/components/ui/card';
import Image from 'next/image';
import { ArrowRight, Book, Terminal, Shield, Lock, TriangleAlert } from 'lucide-react';
import { ApiAccessSection } from '~/@/components/docs/api-access-section';
import { WebApiSchema } from '~/@/components/seo/web-api-schema';
import { planPricePerMonth } from "~/@/config/pricing";
import { API_RATE_LIMITS, formatCount } from "~/@/config/plan-limits";
import { siteConfig } from '~/@/config/site';
import { docParts, inlineParts } from '~/@/lib/uplift/docs';
import { cn } from '~/@/lib/utils';
import { apiDocsMetadata } from './docs-metadata';

// Without this the page served the homepage's title and description.
export const metadata: Metadata = apiDocsMetadata({
  title: 'API Reference — ASX Short Positions, Housing, Economy',
  description:
    'Reference for the Shorted public API: ASIC short positions for every ASX stock, house prices, ABS and RBA economic series and the register of interests.',
  canonical: `${siteConfig.url}/docs/api`,
});

/** The spec's own introduction: its paragraphs, its `code` and its sample, not the raw text. */
function ApiIntro({ description }: { description?: string }) {
  const parts = docParts(description);
  if (parts.length === 0) {
    return <p className="text-xl text-muted-foreground">Reference documentation for the Shorted API.</p>;
  }
  return (
    <div className="space-y-4 text-muted-foreground">
      {parts.map((part, index) =>
        part.kind === 'code' ? (
          <pre key={index} className="overflow-x-auto rounded-lg border border-border bg-muted p-4 text-xs text-foreground">
            <code>{part.text}</code>
          </pre>
        ) : (
          <p key={index} className={cn('break-words', index === 0 ? 'text-xl' : 'text-sm leading-relaxed')}>
            {inlineParts(part.text).map((piece, at) =>
              piece.kind === 'code' ? (
                <code key={at} className="rounded bg-muted px-1 py-0.5 text-[0.9em] text-foreground">{piece.text}</code>
              ) : piece.kind === 'link' ? (
                <a key={at} href={piece.text} className="text-primary underline [overflow-wrap:anywhere]">{piece.text}</a>
              ) : (
                piece.text
              ),
            )}
          </p>
        ),
      )}
    </div>
  );
}

export default async function ApiDocsIndex() {
  const spec = await parseOpenAPISpec();
  const surface = summarizePublicSurface(spec.endpoints);

  return (
    <div className="container max-w-4xl py-10 space-y-16">
      <WebApiSchema />
      <div className="space-y-4">
        <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">
          {spec.info.title}
        </h1>
        <ApiIntro description={spec.info.description} />
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <Card className="relative overflow-hidden group">
          <CardHeader>
            <Image src="/assets/api-access-small.png" alt="" width={40} height={40} className="h-10 w-10 mb-2" />
            <CardTitle>Quick Start</CardTitle>
            <CardDescription>
              Get up and running with our API in minutes with our cURL and SDK examples.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link 
              href={`/docs/api/${spec.endpoints[0]?.id}`}
              className="flex items-center text-sm font-medium text-primary hover:underline"
            >
              View first endpoint
              <ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden group">
          <CardHeader>
            <div className="p-2 w-fit rounded-lg bg-primary/10 text-primary mb-2">
              <Book className="h-6 w-6" />
            </div>
            <CardTitle>Authentication</CardTitle>
            <CardDescription>
              Use a Bearer token for programmatic access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <a 
              href="#authentication"
              className="flex items-center text-sm font-medium text-primary hover:underline"
            >
              Read auth guide
              <ArrowRight className="ml-1 h-4 w-4" />
            </a>
          </CardContent>
        </Card>
      </div>

      <section id="authentication" className="space-y-8 scroll-mt-20">
        <div className="space-y-4">
          <h2 className="text-3xl font-bold tracking-tight">Authentication</h2>
          <p className="text-muted-foreground">
            The Shorted API uses Bearer Tokens to authenticate requests. You can generate a personal access token 
            directly from this dashboard if you are signed in.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-6">
            <div className="space-y-4">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <Shield className="h-5 w-5 text-primary" />
                Bearer Token
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Include your API key in the <code>Authorization</code> header of your requests.
                {" "}For programmatic access, use a valid token as required by{" "}
                <Link href="/terms" className="underline">section 13 of the terms of use</Link>.
                Anonymous responses are subject to per-IP limits and do not grant reuse rights.
              </p>
              <div className="bg-muted rounded-lg p-4 font-mono text-xs text-foreground border border-border">
                Authorization: Bearer YOUR_API_KEY
              </div>
            </div>

            {/*
              Derived from the generated spec, never restated by hand. This
              section used to list "Private: GetStockData, MintToken";
              GetStockData is VISIBILITY_PUBLIC and answers anonymously, so the
              prose sent an integrator down a token-minting path they did not
              need (issue #536). The spec is pruned to exactly the public set,
              so anything documented here is reachable without a token.
            */}
            <div className="space-y-4">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <Lock className="h-5 w-5 text-primary" />
                Public vs Private
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Every one of the <strong>{surface.publicCount}</strong> endpoints in this
                reference is <strong>public</strong>. This describes which methods the
                service exposes. The reference is generated from the protobuf definitions.
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                <strong>Private</strong> methods — account and billing operations such as
                minting a token — are not documented here at all. If you cannot find an
                endpoint on this page, it is not part of the public API; there is no
                public endpoint that a token unlocks.
              </p>
            </div>
          </div>

          <div>
            <ApiAccessSection checkoutTier="api_access" />
          </div>
        </div>
      </section>

      <section id="rate-limits" className="space-y-8 scroll-mt-20">
        <div className="space-y-4">
          <h2 className="text-3xl font-bold tracking-tight">Rate Limits &amp; Usage Policy</h2>
          <p className="text-muted-foreground">
            All API requests are subject to rate limiting. Limits vary by subscription tier and are enforced
            using a sliding window algorithm.
          </p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Image src="/assets/premium-icon-small.png" alt="" width={24} height={24} className="h-6 w-6" />
              <CardTitle className="text-xl">Rate Limit Tiers</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground mb-4">
              These limits apply to <strong>programmatic API access</strong>. Every endpoint answers at every
              tier: a plan changes the limits, not which endpoints you can call. Browser access via
              shorted.com.au has its own, higher limits.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-3 pr-4 font-semibold">Tier</th>
                    <th className="text-left py-3 pr-4 font-semibold">Per Minute</th>
                    <th className="text-left py-3 pr-4 font-semibold">Per Month</th>
                    <th className="text-left py-3 font-semibold">How you get it</th>
                  </tr>
                </thead>
                <tbody className="text-muted-foreground">
                  <tr className="border-b">
                    <td className="py-3 pr-4 font-medium text-foreground">Anonymous</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.anonymous.perMinute)}</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.anonymous.perMonth)}</td>
                    <td className="py-3">No token, counted per IP address</td>
                  </tr>
                  <tr className="border-b">
                    <td className="py-3 pr-4 font-medium text-foreground">Free and Premium (signed in)</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.premium.perMinute)}</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.premium.perMonth)}</td>
                    <td className="py-3">Premium can create API tokens; a free account cannot</td>
                  </tr>
                  <tr className="border-b">
                    {/*
                      This is the API Access tier. Do NOT link this to
                      /pricing — that page covers Premium only and says
                      nothing about API access, so it is a dead end for a
                      developer reading this table. The purchase path is the
                      ApiAccessSection in #authentication on this same page.

                      The price comes from ~/@/config/pricing, which checkout
                      also validates the Stripe price against — change it
                      there, never inline.
                    */}
                    <td className="py-3 pr-4 font-medium text-foreground">
                      API Access{" "}
                      <a href="#authentication" className="font-normal underline">
                        ({planPricePerMonth("apiAccess")})
                      </a>
                    </td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.apiAccess.perMinute)}</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.apiAccess.perMonth)}</td>
                    <td className="py-3">API tokens at the higher limits</td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-foreground">Enterprise</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.enterprise.perMinute)}</td>
                    <td className="py-3 pr-4">{formatCount(API_RATE_LIMITS.enterprise.perMonth)}</td>
                    <td className="py-3">By arrangement, not sold online</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <TriangleAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <CardTitle className="text-xl">Usage Policy</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  Automated access requires a valid API token.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  Scraping without authentication is prohibited.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  Requests without valid <code className="text-xs bg-muted px-1 py-0.5 rounded">User-Agent</code> headers may be blocked.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  Browser-tier rate limits only apply to requests originating from shorted.com.au.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  Abuse results in IP-level blocking.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground flex-shrink-0" />
                <span className="min-w-0 break-words">
                  For bulk data access, contact{' '}
                  <a href="mailto:support@shorted.com.au" className="text-primary hover:underline">
                    support@shorted.com.au
                  </a>.
                </span>
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              <CardTitle className="text-xl">Response Headers</CardTitle>
            </div>
            <CardDescription>
              All API responses include rate limit headers so you can monitor your usage programmatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="bg-muted rounded-lg p-4 font-mono text-xs text-foreground border border-border space-y-1">
              <div><code>X-RateLimit-Limit</code>: 120 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-muted-foreground"># Per-minute limit (0 = unlimited)</span></div>
              <div><code>X-RateLimit-Remaining</code>: 115 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-muted-foreground"># Requests remaining this minute</span></div>
              <div><code>X-RateLimit-Reset</code>: 1706918400 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-muted-foreground"># Unix timestamp when minute window resets</span></div>
              <div><code>X-RateLimit-Monthly-Limit</code>: 10000 &nbsp;&nbsp;&nbsp;&nbsp;<span className="text-muted-foreground"># Monthly request cap</span></div>
              <div><code>X-RateLimit-Monthly-Used</code>: 150 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-muted-foreground"># Requests used this month</span></div>
              <div><code>X-RateLimit-Monthly-Reset</code>: 1709251200 <span className="text-muted-foreground"># Start of next billing month</span></div>
            </div>
            <p className="text-sm text-muted-foreground mt-4">
              When rate limited, the API returns HTTP <code className="text-xs bg-muted px-1 py-0.5 rounded">429 Too Many Requests</code> with
              a <code className="text-xs bg-muted px-1 py-0.5 rounded">Retry-After</code> header indicating how many seconds to wait.
            </p>
          </CardContent>
        </Card>
      </section>

      <section id="client-guides" className="space-y-8 scroll-mt-20">
        <div className="space-y-4">
          <h2 className="text-3xl font-bold tracking-tight">Client Guides</h2>
          <p className="text-muted-foreground">
            Detailed guides for calling the Shorted API from your preferred language. All examples use
            standard HTTP — no SDK installation required.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { slug: 'curl', name: 'cURL', description: 'Command-line HTTP requests', color: 'text-muted-foreground', bg: 'bg-muted' },
            { slug: 'javascript', name: 'JavaScript', description: 'Browser and Node.js with fetch', color: 'text-primary', bg: 'bg-primary/10' },
            { slug: 'python', name: 'Python', description: 'HTTP requests with the requests library', color: 'text-accent', bg: 'bg-accent/10' },
            { slug: 'typescript', name: 'TypeScript', description: 'Type-safe fetch with interfaces', color: 'text-primary', bg: 'bg-primary/10' },
            { slug: 'go', name: 'Go', description: 'HTTP examples using net/http', color: 'text-accent', bg: 'bg-accent/10' },
            { slug: 'java', name: 'Java', description: 'HttpURLConnection for JVM apps', color: 'text-primary', bg: 'bg-primary/10' },
          ].map((lang) => (
            <Link key={lang.slug} href={`/docs/api/clients/${lang.slug}`}>
              <Card className="h-full hover:bg-accent/50 transition-colors group">
                <CardHeader className="pb-3">
                  <div className={`p-2 w-fit rounded-lg ${lang.bg} ${lang.color} mb-2`}>
                    <Terminal className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-lg flex items-center gap-2">
                    {lang.name}
                    <ArrowRight className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </CardTitle>
                  <CardDescription>{lang.description}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <div className="space-y-6">
        <h2 className="text-3xl font-bold tracking-tight border-b pb-2">API Resources</h2>
        <div className="grid grid-cols-1 gap-4">
          {spec.groups.map((group, i) => (
            <div key={i} className="space-y-3">
              <h3 className="break-words text-lg font-semibold text-muted-foreground">{group.title}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {group.endpoints.slice(0, 4).map((endpoint, j) => (
                  <Link 
                    key={j} 
                    href={`/docs/api/${endpoint.id}`}
                    className="flex items-center justify-between p-3 rounded-lg border bg-card hover:bg-accent hover:text-accent-foreground transition-colors group"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] font-bold uppercase text-primary">{endpoint.method}</span>
                      <span className="text-sm font-medium truncate max-w-[150px]">{endpoint.summary ?? endpoint.path}</span>
                    </div>
                    <ArrowRight className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </Link>
                ))}
                {group.endpoints.length > 4 && (
                  <Link 
                    href={`/docs/api/${group.endpoints[4]?.id ?? ''}`}
                    className="flex items-center justify-center p-3 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-accent transition-colors"
                  >
                    View {group.endpoints.length - 4} more...
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
