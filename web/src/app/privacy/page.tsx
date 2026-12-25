import { type Metadata } from "next";
import { Separator } from "~/@/components/ui/separator";
import { siteConfig } from "~/@/config/site";
import { PrivacyBody } from "./body";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Privacy Policy for Shorted.com.au - Learn how we collect, use, and protect your personal information when using our ASX short position tracking platform.",
  keywords: [
    "Shorted privacy policy",
    "data protection",
    "personal information",
    "ASX data privacy",
    "Australian privacy law",
  ],
  alternates: {
    canonical: `${siteConfig.url}/privacy`,
  },
  openGraph: {
    title: "Privacy Policy",
    description:
      "Learn how Shorted.com.au collects, uses, and protects your personal information.",
    url: `${siteConfig.url}/privacy`,
    type: "website",
  },
};

export default function PrivacyPage() {
  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      {/* Header Section */}
      <div className="space-y-4 mb-12">
        <h1 className="text-4xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="text-lg text-muted-foreground">
          Last updated: December 2026
        </p>
        <Separator className="my-6" />
      </div>

      {/* Content Sections */}
      <PrivacyBody />

      {/* Footer */}
      <div className="mt-16 pt-8 border-t border-border">
        <p className="text-sm text-muted-foreground text-center">
          © {new Date().getFullYear()} Gamma Systems Pty Ltd. All rights
          reserved.
        </p>
      </div>
    </div>
  );
}
