"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "~/@/components/ui/button";
import { Textarea } from "~/@/components/ui/textarea";
import { type PublicCommunityPulseItem } from "~/@/types/community";
import { postFailure } from "./post-failure";

interface CommunityPulseFormProps {
  stockCode: string;
  onCreated: (pulseItem: PublicCommunityPulseItem) => void;
}

export function CommunityPulseForm({
  stockCode,
  onCreated,
}: CommunityPulseFormProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [body, setBody] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failure, setFailure] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setFailure("");

    try {
      const response = await fetch(`/api/community/${stockCode}/pulse`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body }),
      });

      if (!response.ok) {
        setFailure(postFailure(response.status));
        return;
      }

      const data = (await response.json()) as {
        pulse: PublicCommunityPulseItem;
      };
      onCreated(data.pulse);
      setBody("");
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
      <Button variant="outline" onClick={() => setIsOpen(true)}>
        Drop a pulse
      </Button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="grid gap-3 rounded-xl border border-border/70 bg-card/90 p-4 shadow-sm"
    >
      <div className="grid gap-1.5">
        <label htmlFor="community-pulse-body" className="text-sm font-medium">
          Pulse update
        </label>
        <Textarea
          id="community-pulse-body"
          // The button that was pressed has gone, and would leave the keyboard at the top of the page.
          autoFocus
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={3}
        />
      </div>

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Posting..." : "Post pulse"}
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
