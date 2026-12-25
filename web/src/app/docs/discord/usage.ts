type Option = { name: string; required?: boolean };

/** `/chart <code> [view] [period]`, from the registered command itself. */
export function usage(name: string, options: unknown): string {
  const args = ((options ?? []) as Option[]).map((o) =>
    o.required ? `<${o.name}>` : `[${o.name}]`,
  );
  return [`/${name}`, ...args].join(" ");
}
