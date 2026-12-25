import { type Metadata } from "next";
import { siteConfig } from "~/@/config/site";
import { Separator } from "~/@/components/ui/separator";
import { TermsBody } from "./body";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service and Privacy Policy for Shorted - Australian short selling data and insights platform.",
  alternates: { canonical: `${siteConfig.url}/terms` },
};

const Page = () => {
  return (
    <div className="container mx-auto px-4 py-12 max-w-4xl">
      {/* Header Section */}
      <div className="space-y-4 mb-12">
        <h1 className="text-4xl font-bold tracking-tight">Terms of Service</h1>
        <p className="text-lg text-muted-foreground">
          Last updated: 13 December 2026
        </p>
        <Separator className="my-6" />
      </div>

      {/* Content Sections */}
      <TermsBody />

      {/* Footer */}
      <div className="mt-16 pt-8 border-t border-border">
        <p className="text-sm text-muted-foreground text-center">
          © {new Date().getFullYear()} Gamma Systems Pty Ltd. All rights
          reserved.
        </p>
      </div>
    </div>
  );
};

export default Page;
