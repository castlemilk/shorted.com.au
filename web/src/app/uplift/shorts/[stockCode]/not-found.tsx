import { ButtonLink, Icon } from "~/@/components/uplift/primitives";

/** Inside a stock, such as a community thread that is gone. */
export default function UpliftStockPartNotFound() {
  return (
    <section className="sh-empty">
      <span className="sh-empty-icon">
        <Icon name="search" size={26} />
      </span>
      <h1>There is nothing at this address</h1>
      <p>It may have been removed. The tabs above have the rest of this stock.</p>
      <ButtonLink href="/stocks">Search stocks</ButtonLink>
    </section>
  );
}
