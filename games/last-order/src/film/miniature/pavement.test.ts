import { expect, it } from "vitest";
import { rainImpact, puddleCoverage } from "./pavement";

it("places the main raindrop inside a puddle with pavement on each side", () => {
  expect(puddleCoverage(rainImpact.x, rainImpact.z)).toBe(1);
  for (const [x, z] of [[0, 1], [0, 9], [-4, 5], [3.5, 5]] as const) {
    expect(puddleCoverage(x, z)).toBe(0);
  }
});
