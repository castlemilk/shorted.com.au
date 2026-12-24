import Link from "next/link";
import { Icon } from "../primitives";

/** Sets an alert on the row it sits in. */
export function AlertLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} prefetch={false} className="sh-mk-alert" aria-label={label} title={label}>
      <Icon name="alert" size={16} />
    </Link>
  );
}
