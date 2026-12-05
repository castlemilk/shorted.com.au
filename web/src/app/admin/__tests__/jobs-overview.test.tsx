import { render, screen, within } from "@testing-library/react";
import type {
  JobsOverview as JobsOverviewData,
  JobStatus,
} from "~/app/actions/getJobsOverview";
import { JobsOverview } from "../jobs-overview";

jest.mock("~/app/actions/runJob", () => ({ runJobNow: jest.fn() }));
jest.mock("../sync-validation", () => ({
  SyncValidationPanel: () => <div data-testid="sync-validation" />,
}));

const existingJob: JobStatus = {
  name: "existing-gcp-job",
  displayName: "Existing GCP job",
  category: "Platform",
  type: "job",
  region: "australia-southeast1",
  schedule: "0 3 * * *",
  scheduleHuman: "Daily at 03:00",
  schedulerState: "ENABLED",
  lastRunAt: "2026-12-05T02:00:00Z",
  lastRunStatus: "succeeded",
  lastSuccessAt: "2026-12-05T02:00:00Z",
  durationSeconds: 12,
  succeededCount: 1,
  failedCount: 0,
  runningCount: 0,
  executionName: "execution-1",
  message: "",
  logUri: "",
  lastAttemptAt: "2026-12-05T02:00:00Z",
  health: "ok",
};

function overview(overrides: Partial<JobsOverviewData> = {}): JobsOverviewData {
  return {
    jobs: [existingJob],
    stale: false,
    errored: false,
    ...overrides,
  } as JobsOverviewData;
}

describe("JobsOverview read completeness", () => {
  it("shows the warning and fixed notes without inventing healthy crawl rows", () => {
    const note = "Housing crawl status could not be read; its job rows are unavailable.";
    render(
      <JobsOverview
        overview={overview({ incomplete: true, notes: [note], stale: true })}
      />,
    );

    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("Job status is incomplete");
    expect(warning).toHaveTextContent(note);
    expect(screen.getByText("showing cached data")).toBeInTheDocument();

    const existingRow = screen.getByRole("row", { name: /Existing GCP job/ });
    expect(within(existingRow).getByText("ok")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByText(/Housing Crawl/)).not.toBeInTheDocument();
  });

  it("does not warn when every source was read", () => {
    render(<JobsOverview overview={overview({ incomplete: false, notes: [] })} />);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Existing GCP job/ })).toBeInTheDocument();
  });
});
