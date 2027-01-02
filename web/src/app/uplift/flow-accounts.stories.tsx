import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { StatementFlow } from "~/@/components/uplift/stock/statement-flow";
import { upliftStatementYears } from "~/@/mocks/fixtures/uplift-statement-flow";
import { FlowPage, Room, fitsEverywhere, inDark } from "./_flow-story";
import { settled } from "./_story-frame";
import "~/styles/uplift/flow.css";
import "~/styles/uplift/kept.css";

/** The flow chart of a company's accounts, on its Financials tab. */
const meta: Meta = {
  title: "Uplift/Flow Accounts",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/shorts/PLS/financials" } },
  },
  decorators: [
    (Story) => (
      <FlowPage>
        <Story />
      </FlowPage>
    ),
  ],
  play: ({ canvasElement }) => settled(canvasElement.ownerDocument),
};
export default meta;
type Story = StoryObj;

const Chart = ({ years = upliftStatementYears }) => (
  <div className="sh-kept">
    <StatementFlow company="PLS" years={years} />
  </div>
);
export const Light: Story = { render: () => <Chart /> };
/** A year with a loss. */
export const Dark: Story = { render: () => <Chart years={upliftStatementYears.slice(0, 1)} />, beforeEach: inDark };
/** Not a picture: every button and box holds its words, at every width, in both years. */
export const Fits: Story = {
  render: () => <Room><Chart /></Room>,
  tags: ["no-visual"],
  play: ({ canvasElement }) => fitsEverywhere(canvasElement, [/^FY25$/, /^FY26$/]),
};
