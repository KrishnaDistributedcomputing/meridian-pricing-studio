import { expect } from "@playwright/test";

// Sample the actual animated element in screen coordinates. A reversed path
// can look correct when looking at a screenshot of a single frame.
export async function checkMotion(groups) {
  await expect(groups.first()).toBeAttached();
  const failures = await groups.evaluateAll(edges => {
    const errors = [];
    for (const edge of edges) {
      const line = edge.querySelector("path[marker-end]");
      const dot = edge.querySelector("[data-flow-dot]");
      const markerId = line?.getAttribute("marker-end")?.match(/#([^)]+)\)/)?.[1];
      const arrow = document.getElementById(markerId);
      const animation = dot?.getAnimations()[0];
      if (arrow?.getAttribute("orient") !== "auto" || !animation || !line.getTotalLength()) {
        errors.push("Missing directional marker, line or motion");
        continue;
      }
      const { delay, duration } = animation.effect.getTiming();
      const time = animation.currentTime;
      const playing = animation.playState === "running";
      animation.pause();
      for (const fraction of [.15, .85]) {
        animation.currentTime = delay + duration * (1 + fraction);
        const expected = line.getPointAtLength(line.getTotalLength() * fraction).matrixTransform(line.getScreenCTM());
        const actual = new DOMPoint().matrixTransform(dot.getScreenCTM());
        if (Math.hypot(actual.x - expected.x, actual.y - expected.y) > 2) {
          errors.push([edge.dataset.flowFrom, edge.dataset.flowTo, fraction]);
        }
      }
      animation.currentTime = time;
      if (playing) animation.play();
    }
    return errors;
  });
  expect(failures, "Dots follow their arrows from start to finish").toEqual([]);
}
