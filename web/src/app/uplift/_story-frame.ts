import localFont from "next/font/local";
import { waitFor } from "storybook/test";

/** The face for figures. The site loads it from app/layout.tsx, which no story renders. */
export const figures = localFont({
  src: [
    { path: "../../fonts/ibm-plex-mono/IBMPlexMono-Latin-400.woff2", weight: "400" },
    { path: "../../fonts/ibm-plex-mono/IBMPlexMono-Latin-500.woff2", weight: "500" },
    { path: "../../fonts/ibm-plex-mono/IBMPlexMono-Latin-600.woff2", weight: "600" },
  ],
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
  // A lazy image that something clips, or that only touches the edge, is never asked for.
  for (const image of onScreen()) image.loading = "eager";
  await waitFor(() => {
    const waiting = onScreen().find(
      // A logo that failed is complete too, until the next address or the code takes its place.
      (image) => !image.complete || (image.naturalWidth === 0 && image.closest(".sh-slogo")),
    );
    if (waiting) throw new Error(`${waiting.src} is still loading`);
  }, wait);
  await Promise.all(onScreen().map((image) => image.decode().catch(() => undefined)));
}

/** Asks for less motion, so that a drawing the code moves is still when its picture is taken. */
export function still(): () => void {
  const ask = window.matchMedia;
  window.matchMedia = (query) => ask.call(window, query.includes("prefers-reduced-motion") ? "all" : query);
  return () => {
    window.matchMedia = ask;
  };
}

/**
 * For stories that press something first. The visual run, and the frames in phone.stories.tsx,
 * would otherwise take their picture half way: they wait while this mark says "false".
 */
export const holdThePicture = () => {
  document.body.dataset.visualReady = "false";
  return () => {
    delete document.body.dataset.visualReady;
  };
};
export const takeThePicture = (page: Document) => {
  page.body.dataset.visualReady = "true";
};
