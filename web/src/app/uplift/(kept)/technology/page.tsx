import Current from "~/app/technology/page";

/** The current `/technology`, in the uplift. See docs/web-ui-uplift.md, "Adding a page". */
export default function Page() {
  return (
    <main>
      <Current />
    </main>
  );
}

export { metadata } from "~/app/technology/page";

// Next reads these from this file's own text, so they are repeated and not re-exported.
export const revalidate = 86400;
