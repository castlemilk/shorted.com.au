import {
  getSubscriptionStatus,
  type SubscriptionInfo,
} from "~/app/actions/subscription";

let reading: { userId: string; answer: Promise<SubscriptionInfo> } | null = null;

/**
 * The member's plan, read once for everyone who asks at the same moment.
 *
 * The page's own check and the unpaid-card banner both ask as a signed-in page opens. Server
 * actions run one after another, so a second read holds back whatever the page asks for next.
 * An answer that has arrived is not kept: a later call asks again.
 */
export function readSubscription(userId: string): Promise<SubscriptionInfo> {
  if (reading?.userId === userId) return reading.answer;
  const mine = {
    userId,
    answer: (async () => getSubscriptionStatus())().finally(() => {
      if (reading === mine) reading = null;
    }),
  };
  reading = mine;
  return mine.answer;
}
