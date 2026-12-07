import { expect, it } from "vitest";
import { frameHandoff } from "./camera";
import { limitStreetDistance, streetCos, streetOffset, streetSin } from "./street";

it("keeps the moving camera at walking height inside the lane", () => {
  for (let i = 0; i <= 60; i++) {
    const { yaw, pitch, distance, focus } = frameHandoff(i * Math.PI / 30);
    const height = focus[1] + distance * Math.sin(pitch);
    const x = focus[0] + distance * Math.cos(pitch) * Math.sin(yaw);
    expect(height).toBeGreaterThan(1.45);
    expect(height).toBeLessThan(1.85);
    expect(Math.abs(x)).toBeLessThan(3.2);
  }
});


it("keeps a zoomed-out corner camera inside the street on desktop and phone", () => {
  for (const fit of [1, 1.16]) {
    for (let degrees = -180; degrees <= 180; degrees += 5) {
      const yaw = degrees*Math.PI/180, pitch = .035;
      const dx = Math.sin(yaw)*Math.cos(pitch), dz = Math.cos(yaw)*Math.cos(pitch);
      const range = limitStreetDistance(-.17,-.18,dx,dz,24*fit);
      const x = -.17 + dx*range - streetOffset, z = -.18 + dz*range;
      expect(Math.abs(streetCos*x-streetSin*z)).toBeLessThan(3.6);
    }
  }
});
