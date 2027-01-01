import { readFileSync } from "node:fs";
import { join } from "node:path";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { FEATURED, type FeaturedItem } from "~/@/components/news/masthead/featured";
import { HomeStory } from "../home/home-story";

const story: FeaturedItem = {
  href: "/features/any",
  kicker: "Investigation",
  headline: "Who lends the shares",
  standfirst: "Follow one parcel for a year.",
};
const band = () => screen.getByRole("region");

test("any story fills the place: with an ordinary picture, or with none", () => {
  const { rerender, container } = render(<HomeStory item={{ ...story, image: "/assets/any.webp" }} />);
  expect(band()).toHaveAccessibleName("Who lends the shares");
  expect(band()).toHaveClass("has-picture");
  expect(screen.getByRole("link", { name: "Read the story" })).toHaveAttribute("href", "/features/any");
  expect(container.querySelector("img")).toHaveAttribute("src", expect.stringContaining(encodeURIComponent("/assets/any.webp")));
  rerender(<HomeStory item={story} />);
  expect(container.querySelector("img")).toBeNull();
  expect(band()).not.toHaveClass("has-picture");
  expect(screen.getByText("Follow one parcel for a year.")).toBeInTheDocument();
});

test("a long title is set smaller", () => {
  const { rerender } = render(<HomeStory item={story} />);
  expect(band()).not.toHaveClass("is-long");
  rerender(<HomeStory item={{ ...story, headline: "How a quiet change to one line of the margin rules moved a billion dollars" }} />);
  expect(band()).toHaveClass("is-long");
});

test("a wide picture brings its own ground, and the first story of the list leads", () => {
  const wide = { art: "/a.webp", artSmall: "/b.webp", ground: "#102030" };
  const { rerender, container } = render(<HomeStory item={{ ...story, wide }} />);
  expect(band()).toHaveClass("is-wide");
  expect(band()).toHaveStyle({ background: "#102030" });
  expect(screen.getByText("Follow one parcel for a year.")).toBeInTheDocument();
  rerender(<HomeStory />);
  expect(container.querySelector("img")).toHaveAttribute("src", FEATURED[0]!.wide?.art);
});

/** What the site leads with changes: the page must not be built around the story of the day. */
test("nothing on the home page names a story", () => {
  const files = ["@/components/uplift/home/home-story.tsx", "styles/uplift/landing-rest.css", "app/uplift/page.tsx"];
  const code = files.map((file) => readFileSync(join(__dirname, "../../../..", file), "utf8")).join("\n");
  for (const { headline, href } of FEATURED) {
    expect(code.toLowerCase()).not.toContain(headline.toLowerCase());
    expect(code).not.toContain(href);
  }
});
