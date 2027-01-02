import type { NextRequest } from "next/server";
import { getShortLevels } from "~/app/actions/shorts/getShortLevels";
import { upliftAnswer } from "~/@/lib/uplift/api";

// Never at build time, where there is no API to read. getShortLevels holds the answer.
export const dynamic = "force-dynamic";
/** The first read of a day asks for five whole reports. */
export const maxDuration = 60;

/** What the chart of short levels draws. Not found without the uplift flag. */
export const GET = (request: NextRequest) => upliftAnswer(request, "short levels", getShortLevels);
