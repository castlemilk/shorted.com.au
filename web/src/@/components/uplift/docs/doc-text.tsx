import { Fragment } from "react";
import { siteConfig } from "~/@/config/site";
import { inlineParts } from "~/@/lib/uplift/docs";
import { TextLink } from "../primitives";

/** One paragraph of the spec's text, with its code and addresses set as such. */
export function DocText({ text }: { text: string }) {
  return inlineParts(text).map((part, index) => {
    if (part.kind === "code") return <code key={index}>{part.text}</code>;
    if (part.kind === "text") return <Fragment key={index}>{part.text}</Fragment>;
    const own = part.text.startsWith(`${siteConfig.url}/`);
    return own ? (
      <TextLink key={index} href={part.text.slice(siteConfig.url.length)}>
        {part.text}
      </TextLink>
    ) : (
      <a key={index} className="sh-lnk" href={part.text} rel="noopener noreferrer">
        {part.text}
      </a>
    );
  });
}
