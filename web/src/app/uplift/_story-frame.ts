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
  const wait = { timeout: 10_000 };
  // `fonts.ready` is already true before the first face is asked for.
  await waitFor(() => {
    if (page.fonts.size === 0) throw new Error("No faces yet");
  }, wait);
  await Promise.all(Array.from(page.fonts, (face) => face.load().catch(() => undefined)));

  const height = page.defaultView?.innerHeight ?? 0;
  const onScreen = () =>
    Array.from(page.images).filter((image) => {
      const { top, bottom, width } = image.getBoundingClientRect();
      return width > 0 && bottom > 0 && top < height;
    });
  await waitFor(() => {
    const waiting = onScreen().find((image) => !image.complete);
    if (waiting) throw new Error(`${waiting.src} is still loading`);
  }, wait);
  await Promise.all(onScreen().map((image) => image.decode().catch(() => undefined)));
}
