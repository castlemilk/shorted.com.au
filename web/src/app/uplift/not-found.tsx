import { ButtonLink, Icon } from "~/@/components/uplift/primitives";

export default function UpliftNotFound() {
  return (
    <main id="content" className="sh-page">
      <section className="sh-empty">
        <span className="sh-empty-icon">
          <Icon name="search" size={26} />
        </span>
        <h1>We could not find that page</h1>
        <p>The address may have changed. The home page has the latest report.</p>
        <ButtonLink href="/" variant="primary">Go to the home page</ButtonLink>
      </section>
    </main>
  );
}
