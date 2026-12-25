import { requireAdmin } from "~/server/admin";
import type { FlagAnswer } from "~/@/lib/flags/evaluate";
import type { FlagDefinition } from "~/@/lib/flags/registry";
import { flagReport, type FlagReport } from "~/@/lib/flags/status";
import Container from "@/components/ui/container";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const WHY: Record<FlagAnswer["reason"], string> = {
  missing: "Flaggr has no such flag in this service and environment, so it answers its fallback",
  disabled: "The flag is switched off, so it answers its default",
  override: "An override names you",
  targeting: "A rule matches you",
  default: "No override or rule matches you, so it answers its default",
};

const FLAGGR: Record<FlagReport["flaggr"], string> = {
  answered: "Flaggr answered",
  "no answer": "Flaggr did not answer, so every flag of the site is at its fallback",
  "not set up": "FLAGGR_API_KEY or FLAGGR_SERVICE_ID is not set on this server, so every flag of the site is at its fallback",
};

const WHERE = {
  web: "the site",
  edge: "the edge",
  chat: "the chat service",
  newsroom: "the newsroom job",
} satisfies Record<FlagDefinition["surfaces"][number], string>;

/** Which of our servers drew this page: they have settings of their own, and can be on another release. */
function thisServer(): string {
  const host = process.env.VERCEL ? "Vercel" : "a container, not Vercel";
  return `${host}, release ${process.env.SHORTED_BUILD_COMMIT ?? "local"}`;
}

export default async function AdminFlagsPage() {
  const { email, userId } = await requireAdmin();
  const { flaggr, flags } = await flagReport({ email, userId });
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Container>
      <div className="space-y-6 py-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Feature flags</h1>
          <p className="mt-1 text-muted-foreground">
            What each flag answers for you, {email}, and why. They are switched in Flaggr, not here.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>This page</CardTitle>
            <CardDescription>
              Compare it with where you see the wrong version: another server has its own settings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm sm:grid-cols-[8rem_1fr]">
              <dt className="text-muted-foreground">Drawn by</dt>
              <dd>{thisServer()}</dd>
              <dt className="text-muted-foreground">Flaggr</dt>
              <dd>{FLAGGR[flaggr]}</dd>
            </dl>
          </CardContent>
        </Card>

        <ul className="space-y-4">
          {flags.map(({ key, flag, answer }) => (
            <li key={key}>
              <Card>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <span className="break-all font-mono">{key}</span>
                    {answer && (
                      <Badge variant={answer.value ? "default" : "outline"}>
                        {answer.value ? "On for you" : "Off for you"}
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription>{flag.purpose}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p>{answer ? WHY[answer.reason] : `Not answered here. Read by ${flag.surfaces.map((one) => WHERE[one]).join(" and ")}`}.</p>
                  {flag.kind === "release" && (
                    <p className={flag.reviewBy <= today ? "" : "text-muted-foreground"}>
                      {flag.reviewBy <= today
                        ? `Was due another look on ${flag.reviewBy}: can it go?`
                        : `Look at it again by ${flag.reviewBy}.`}
                    </p>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </Container>
  );
}
