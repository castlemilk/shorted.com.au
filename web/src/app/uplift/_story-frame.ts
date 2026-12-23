import { IBM_Plex_Mono } from "next/font/google";
import { waitFor } from "storybook/test";

/** The face for figures. The site loads it from app/layout.tsx, which no story renders. */
export const figures = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
});

/** Waits for the faces and for the pictures on screen, so a screenshot never catches a gap. */
export async function settled(page: Document): Promise<void> {
  await page.fonts.ready;
  const height = page.defaultView?.innerHeight ?? 0;
  await waitFor(
    () => {
      for (const image of page.images) {
        const { top, bottom, width } = image.getBoundingClientRect();
        if (width > 0 && bottom > 0 && top < height && !image.complete) {
          throw new Error(`${image.src} is still loading`);
        }
      }
    },
    { timeout: 10_000 },
  );
}
