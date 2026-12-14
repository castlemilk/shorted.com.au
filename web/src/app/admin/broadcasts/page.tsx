import Link from "next/link";
import { requireAdmin } from "~/server/admin";
import { getBroadcasts } from "~/app/actions/getBroadcasts";
import { BroadcastsClient } from "./broadcasts-client";
import Container from "@/components/ui/container";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Mail } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BroadcastsPage() {
  await requireAdmin();
  const broadcasts = await getBroadcasts();

  return (
    <Container>
      <div className="space-y-6 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Broadcasts</h1>
            <p className="text-muted-foreground mt-1">
              Review and send email broadcasts to active subscribers.
            </p>
          </div>
          <Link
            href="/admin/digest"
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-2 text-xs font-medium hover:bg-accent"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden />
            Preview Rendered Short Digest →
          </Link>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              All Broadcasts
            </CardTitle>
            <CardDescription>
              Broadcasts with status <strong>draft</strong> or <strong>failed</strong> can be
              sent. Sending dispatches to all active subscribers via Resend.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BroadcastsClient initial={broadcasts} />
          </CardContent>
        </Card>
      </div>
    </Container>
  );
}
