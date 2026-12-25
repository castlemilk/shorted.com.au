import { PartyMark } from "~/@/components/politicians/party-mark";
import { partyLabel } from "~/@/lib/politics/party-palette";

/**
 * A party: its tile, whose colour only says which party it is, and its name. The register names
 * no party for some members, and that is said, never guessed.
 */
export function PartyTag({ party }: { party?: string }) {
  if (!party) return <span className="sh-people-party">Party not recorded</span>;
  return (
    <span className="sh-people-party">
      <PartyMark abbreviation={party} size="sm" />
      <span aria-hidden>{partyLabel(party)}</span>
    </span>
  );
}
