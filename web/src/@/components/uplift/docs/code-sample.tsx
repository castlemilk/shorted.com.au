import { CopyText } from "./copy-text";

/** A sample to read and copy. The text is as the caller has it; nothing is changed or wrapped. */
export function CodeSample({
  code,
  title,
  copy = true,
}: {
  code: string;
  /** What the sample is, above it. */
  title?: string;
  copy?: boolean;
}) {
  return (
    <figure className="sh-code">
      {title && <figcaption>{title}</figcaption>}
      {copy && <CopyText value={code} label={title ? `Copy: ${title}` : "Copy code"} />}
      {/* It scrolls sideways, so the keyboard must reach it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0} aria-label={title ?? "Code sample"}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}
