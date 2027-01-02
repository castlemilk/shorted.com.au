import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { LevelsFlow } from "~/@/components/uplift/positions/levels-flow";
import { upliftShortLevels } from "~/@/mocks/fixtures/uplift-short-levels";
import { FlowPage, Room, fitsEverywhere, follow, inDark } from "./_flow-story";
import { settled } from "./_story-frame";
import "~/styles/uplift/flow.css";

/** The flow chart of short levels, on the list of every position. */
const meta: Meta = {
  title: "Uplift/Flow Levels",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/shorts" } },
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

const Chart = () => <LevelsFlow data={upliftShortLevels} />;
export const Light: Story = { render: Chart, play: ({ canvasElement }) => follow(canvasElement, [/^7\.5 to 10%,/]) };
export const Dark: Story = { render: Chart, beforeEach: inDark };
/** Not a picture: every button and box holds its words, at every width, whatever is chosen. */
export const Fits: Story = {
  render: () => <Room><Chart /></Room>,
  tags: ["no-visual"],
  play: ({ canvasElement }) =>
    fitsEverywhere(canvasElement, [/^1M$/, /^6M$/, /^1Y$/, /^3M$/, /^10% or more,/, /^5 to 7\.5%,/, /^Show everything$/]),
};
