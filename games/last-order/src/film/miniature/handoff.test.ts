import { expect, it } from "vitest";
import { handoffPose } from "./handoff";

it("transfers the bowl between supported poses and closes the loop",()=>{
  const start=handoffPose(0);
  const held=handoffPose(8);
  expect(held.bowl.y-start.bowl.y).toBeGreaterThan(.25);
  expect(held.bowl.distanceTo(held.cook)).toBeGreaterThan(.45);
  for(let i=0;i<=360;i++){
    const pose=handoffPose(i/24);
    expect(Math.min(pose.bowl.distanceTo(pose.cook),pose.bowl.distanceTo(pose.palm))).toBeLessThan(.002);
  }
  expect(handoffPose(15)).toEqual(start);
});

it("holds the bowl closer during the pause and lowers it before the return",()=>{
  const lifted=handoffPose(7.25);
  const pause=handoffPose(8.48);
  expect(pause.palm.x).toBeGreaterThan(lifted.palm.x+.08);
  expect(pause.palm.y).toBeGreaterThan(lifted.palm.y+.08);
  expect(pause.palm.distanceTo(handoffPose(8.72).palm)).toBeLessThan(.001);
  expect(handoffPose(10.1).palm.y).toBeLessThan(pause.palm.y);
});
