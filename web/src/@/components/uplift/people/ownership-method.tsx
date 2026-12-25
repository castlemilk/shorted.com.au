import { OwnershipMethodology } from "~/@/components/ownership/ownership-parts";
import {
  OwnershipReportError,
  OwnershipSourceLines,
  type SourceLine,
} from "~/@/components/ownership/ownership-provenance";
import { Section } from "../primitives";

/** An ownership list's sources, how its figures are read, and where to report an error. */
export function OwnershipMethod({ lines, subject }: { lines: SourceLine[]; subject: string }) {
  return (
    <Section id="method" title="Sources and method">
      <div className="sh-kept sh-people-notes">
        <OwnershipSourceLines lines={lines} />
        <OwnershipMethodology className="max-w-[80ch]" />
        <p className="sh-people-note">
          <OwnershipReportError subject={subject} />
        </p>
      </div>
    </Section>
  );
}
