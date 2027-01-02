import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { RegisterFlow } from "~/@/components/uplift/people/register-flow";
import { upliftRegisterFlow } from "~/@/mocks/fixtures/uplift-register-flow";
import { FlowPage, Room, fitsEverywhere, follow, inDark } from "./_flow-story";
import { settled } from "./_story-frame";
import "~/styles/uplift/flow.css";

/** The flow chart of who owns a company, on its register. */
const meta: Meta = {
  title: "Uplift/Flow Register",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/ownership/stocks/PLS" } },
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

const Chart = () => <RegisterFlow data={upliftRegisterFlow} short={{ pct: 14.08, asOf: "2026-12-21" }} notices={{ total: 161, href: "/ownership/notices" }} />;
export const Light: Story = { render: Chart };
export const Dark: Story = {
  render: Chart,
  beforeEach: inDark,
  play: ({ canvasElement }) => follow(canvasElement, [/^Banks and brokers,/]),
};
/** Not a picture: every button and box holds its words, at every width, whatever is chosen. */
export const Fits: Story = {
  render: () => <Room><Chart /></Room>,
  tags: ["no-visual"],
  play: ({ canvasElement }) =>
    fitsEverywhere(canvasElement, [/^Holder$/, /^Move$/, /^Type$/, /^Banks and brokers,/, /^Citigroup,/, /^Show everything$/, /^Type$/]),
};
