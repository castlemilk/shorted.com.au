import { type ClassValue } from "clsx";
import { cn } from "~/@/lib/utils";

type Props = {
  className?: ClassValue;
  children?: React.ReactNode;
};

/**
 * The page measure. Today's look pads it 20px; under the UI uplift
 * (`<html data-ui="uplift">`) it takes the theme's fluid gutter (16px on a
 * phone, 32px from about 800px wide). The padding reads a component variable
 * (src/styles/uplift/surfaces.css), so a caller's `px-*` wins in both looks.
 */
const Container = ({ children, className }: Props) => {
  return (
    <div className={cn("container mx-auto px-[var(--container-px,1.25rem)]", className)}>
      {children}
    </div>
  );
};

export default Container;
