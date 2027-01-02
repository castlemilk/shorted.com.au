import { beforeAll } from "vitest";
import { setProjectAnnotations } from "@storybook/nextjs-vite";
import { configure } from "storybook/test";
import * as projectAnnotations from "./preview";

// waitFor and findBy give up after one second by default. A busy CI machine can
// take longer than that to measure and draw a chart, so let them wait longer. They
// still return as soon as what they wait for is there.
configure({ asyncUtilTimeout: 5_000 });

// Apply all preview decorators, sb.mock registrations, and the project-level
// beforeEach (throwing defaults for unmocked spy calls) to every story test.
const project = setProjectAnnotations([projectAnnotations]);
beforeAll(project.beforeAll);
