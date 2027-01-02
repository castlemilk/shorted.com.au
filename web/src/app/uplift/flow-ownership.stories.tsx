import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { OwnershipFlow } from "~/@/components/uplift/people/ownership-flow";
import { upliftOwnershipFlow } from "~/@/mocks/fixtures/uplift-ownership-flow";
import { FlowPage, Room, fitsEverywhere, follow, inDark } from "./_flow-story";
import { settled } from "./_story-frame";
import "~/styles/uplift/flow.css";

/** The flow chart of ten institutions, on Ownership, Connections. */
const meta: Meta = {
  title: "Uplift/Flow Ownership",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/ownership/connections" } },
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

const Chart = () => <OwnershipFlow data={upliftOwnershipFlow} />;
export const Light: Story = { render: Chart };
export const Dark: Story = {
  render: Chart,
  beforeEach: inDark,
  play: ({ canvasElement }) => follow(canvasElement, [/^AustralianSuper,/, /^Materials,/]),
};
/** Not a picture: every button and box holds its words, at every width, whatever is chosen. */
export const Fits: Story = {
  render: () => <Room><Chart /></Room>,
  tags: ["no-visual"],
  play: ({ canvasElement }) =>
    fitsEverywhere(canvasElement, [/^Holder$/, /^Industry$/, /^Type$/, /^Number of stakes$/, /^Estimated value$/, /^Super funds,/, /^Show everything$/, /^Type$/]),
};
