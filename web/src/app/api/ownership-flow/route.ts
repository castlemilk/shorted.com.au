import type { NextRequest } from "next/server";
import { getOwnershipFlow } from "~/app/actions/ownership/getOwnershipFlow";
import { upliftAnswer } from "~/@/lib/uplift/api";

// Never at build time, where there is no API to read. getOwnershipFlow holds the answer.
export const dynamic = "force-dynamic";
/** The first read asks for some forty institutions, and the default is 15 seconds. */
export const maxDuration = 60;

/**
 * The stakes the ownership flow chart draws. The page asks for them only when the chart comes
 * near the screen, so that the page itself carries none of it. Not found without the uplift flag.
 */
export const GET = (request: NextRequest) => upliftAnswer(request, "ownership flow", getOwnershipFlow);
