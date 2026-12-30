"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "~/@/components/ui/button";
import { Input } from "~/@/components/ui/input";
import { Textarea } from "~/@/components/ui/textarea";
import { type PublicCommunityThread } from "~/@/types/community";
import { type CommunityPromptSeed } from "~/@/lib/community/prompt-seeds";
import { postFailure } from "./post-failure";

type PositionDisclosure = "undisclosed" | "none" | "long" | "short";

const DISCLOSURE_LABELS: Record<PositionDisclosure, string> = {
  undisclosed: "Not disclosed",
  none: "No position (watching)",
  long: "Long position",
  short: "Short position",
};

interface CommunityThreadFormProps {
  stockCode: string;
  promptSeeds?: CommunityPromptSeed[];
  onCreated: (thread: PublicCommunityThread) => void;
}

export function CommunityThreadForm({
  stockCode,
  promptSeeds,
  onCreated,
}: CommunityThreadFormProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [type, setType] = useState<PublicCommunityThread["type"]>("bull");
  const [disclosure, setDisclosure] = useState<PositionDisclosure>("undisclosed");
  const [sourceUrl, setSourceUrl] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState("");

  function applySeed(seed: CommunityPromptSeed) {
    setType(seed.type);
    setTitle(seed.title);
    setBody(seed.body);
    setIsOpen(true);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setFailure("");

    const trimmedBody = body.trim();
    const finalBody =
      disclosure === "undisclosed"
        ? trimmedBody
        : `[Position disclosure: ${DISCLOSURE_LABELS[disclosure]}]\n\n${trimmedBody}`;

    const trimmedSource = sourceUrl.trim();
    const sources =
      trimmedSource && /^https?:\/\//i.test(trimmedSource)
        ? [{ label: "Cited source", url: trimmedSource }]
        : undefined;

    try {
      const response = await fetch(`/api/community/${stockCode}/threads`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type,
          title,
          body: finalBody,
          ...(sources ? { sources } : {}),
        }),
      });

      if (!response.ok) {
        setFailure(postFailure(response.status));
        return;
      }

      const data = (await response.json()) as { thread: PublicCommunityThread };
      onCreated(data.thread);
      setTitle("");
      setBody("");
      setType("bull");
      setDisclosure("undisclosed");
      setSourceUrl("");
      setIsOpen(false);
      startTransition(() => router.refresh());
    } catch {
      setFailure(postFailure());
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isOpen) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setIsOpen(true)}>
          Start a thread
        </Button>
        {promptSeeds && promptSeeds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {promptSeeds.map((seed) => (
              <button
                key={seed.id}
                type="button"
                onClick={() => applySeed(seed)}
                className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
              >
                <Sparkles className="h-3 w-3 text-primary" aria-hidden />
                {seed.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="grid w-full gap-3 rounded-xl border border-border/70 bg-card/90 p-4 shadow-sm"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor="community-thread-type" className="text-sm font-medium">
            Thread type
          </label>
          <select
            id="community-thread-type"
            value={type}
            onChange={(event) =>
              setType(event.target.value as PublicCommunityThread["type"])
            }
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="bull">Bull</option>
            <option value="bear">Bear</option>
            <option value="catalyst">Catalyst</option>
            <option value="question">Question</option>
            <option value="news_reaction">News reaction</option>
          </select>
        </div>

        <div className="grid gap-1.5">
          <label
            htmlFor="community-thread-disclosure"
            className="text-sm font-medium"
          >
            Position disclosure (optional)
          </label>
          <select
            id="community-thread-disclosure"
            value={disclosure}
            onChange={(event) =>
              setDisclosure(event.target.value as PositionDisclosure)
            }
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="undisclosed">Not disclosed</option>
            <option value="none">No position (watching)</option>
            <option value="long">Long {stockCode}</option>
            <option value="short">Short {stockCode}</option>
          </select>
        </div>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="community-thread-title" className="text-sm font-medium">
          Thread title
        </label>
        <Input
          id="community-thread-title"
          // The button that was pressed has gone, and would leave the keyboard at the top of the page.
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="community-thread-body" className="text-sm font-medium">
          Thread body
        </label>
        <Textarea
          id="community-thread-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={4}
        />
      </div>

      <div className="grid gap-1.5">
        <label
          htmlFor="community-thread-source"
          className="text-sm font-medium"
        >
          Source filing or article URL (optional)
        </label>
        <Input
          id="community-thread-source"
          type="url"
          placeholder="https://..."
          value={sourceUrl}
          onChange={(event) => setSourceUrl(event.target.value)}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Share dated evidence, filings, or questions. Community posts are general
        discussion only — not personal financial advice. ASIC short position
        data reflects a T+4 trading-day lag.
      </p>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Posting..." : "Post thread"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setIsOpen(false)}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
