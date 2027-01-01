import { readFileSync } from "node:fs";
import { join } from "node:path";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { FEATURED } from "~/@/components/news/masthead/featured";
import { getAllPosts } from "~/@/lib/api";
import type { Story } from "~/@/lib/uplift/home-story";
import { theStory } from "~/app/uplift/_home/the-story";
import { HomeStory } from "../home/home-story";

const story: Story = {
  title: "Who lends the shares",
  href: "/features/any",
  date: "2026-12-24",
  kind: "Investigation",
  standfirst: "Follow one parcel for a year.",
};
const tile = () => screen.getByRole("link");

test("any story fills the place: with a cover, a weak one, or none", () => {
  const { rerender, container } = render(<HomeStory story={{ ...story, cover: { src: "/assets/any.webp" } }} />);
  expect(tile()).toHaveAttribute("href", "/features/any");
  expect(tile()).toHaveClass("is-full");
  expect(tile()).toHaveTextContent("Investigation, 24 December");
  expect(container.querySelector("img")).toHaveAttribute("src", expect.stringContaining(encodeURIComponent("/assets/any.webp")));
  rerender(<HomeStory story={{ ...story, cover: { src: "/assets/any.webp", width: 400, height: 400 } }} />);
  expect(tile()).toHaveClass("is-small");
  rerender(<HomeStory story={story} />);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("Follow one parcel for a year.")).toBeInTheDocument();
});

test("a long title is set smaller, and what follows its colon takes the standfirst's place", () => {
  const { rerender } = render(<HomeStory story={story} />);
  expect(tile()).not.toHaveClass("is-long");
  rerender(<HomeStory story={{ ...story, title: "How a quiet change moved the market: a billion dollars of short positions" }} />);
  expect(tile()).toHaveClass("is-long");
  expect(screen.getByRole("heading")).toHaveTextContent(/^How a quiet change moved the market$/);
  expect(screen.queryByText("Follow one parcel for a year.")).toBeNull();
  rerender(<HomeStory story={{ ...story, title: "a word ".repeat(20) }} />);
  expect(tile()).toHaveClass("is-longer");
});

test("the page takes whichever came out last, with its cover's size, and none when all are old", () => {
  const newest = theStory(new Date("2026-12-31T00:00:00Z"))!;
  expect(getAllPosts().map(({ title }) => title)).toContain(newest.title);
  expect(newest.cover).toMatchObject({ width: 1600, height: 900 });
  // A feature counts as well as an article, by its own date.
  expect(theStory(new Date("2026-06-24T00:00:00Z"))!.href).toBe(FEATURED[0]!.href);
  expect(theStory(new Date("2040-01-01T00:00:00Z"))).toBeNull();
});

/** What the site leads with changes: the page must not be built around the story of the day. */
test("nothing on the home page names a story", () => {
  const files = [
    "@/components/uplift/home/home-story.tsx",
    "@/lib/uplift/home-story.ts",
    "app/uplift/_home/the-story.ts",
    "app/uplift/page.tsx",
    "styles/uplift/landing.css",
  ];
  const code = files.map((file) => readFileSync(join(__dirname, "../../../..", file), "utf8")).join("\n");
  const named = [...FEATURED.map(({ headline }) => headline), ...getAllPosts().map(({ title }) => title)];
  for (const title of named) expect(code.toLowerCase()).not.toContain(title.toLowerCase());
});
