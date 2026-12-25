"use client";

import { useRouter } from "next/navigation";
import { ALL_STATES, STATE_NAMES, stateSlug } from "~/@/lib/housing/states";

/** Moves between the states without going back up to the national page. */
export function StateSwitch({
  stateCode,
  base,
  suffix = "",
}: {
  stateCode: string;
  base: "/housing" | "/economy";
  /** The rest of the address, such as `/council`. */
  suffix?: string;
}) {
  const router = useRouter();
  return (
    <label className="sh-pl-switch">
      <span className="sh-visually-hidden">Switch state</span>
      <select
        className="sh-input"
        value={stateCode}
        onChange={(event) =>
          router.push(`${base}/${stateSlug(event.currentTarget.value)}${suffix}`)
        }
      >
        {ALL_STATES.map((code) => (
          <option key={code} value={code}>
            {STATE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
