import { ButtonLink, Icon } from "~/@/components/uplift/primitives";

/** Outside the stock layout on purpose: that layout is what throws for an unknown code. */
export default function UpliftStockNotFound() {
  return (
    <main id="content" className="sh-page">
      <section className="sh-empty">
        <span className="sh-empty-icon">
          <Icon name="search" size={26} />
        </span>
        <h1>We could not find that stock</h1>
        <p>It may have delisted, changed its code or never been shorted.</p>
        <ButtonLink href="/stocks" variant="primary">Search stocks</ButtonLink>
      </section>
    </main>
  );
}
