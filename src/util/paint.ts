/**
 * Run `fn` once the browser has painted what's on screen now. Heavy synchronous work (building a map,
 * its 3D scene) blocks painting, so a loader put up just before it would never show: wait for a frame
 * to be drawn first. A hidden tab draws no frames, so a timer stands in.
 */
export function afterPaint(fn: () => void): void {
  let done = false;
  const go = () => { if (!done) { done = true; fn(); } };
  // rAF runs just before the paint; a task queued from it runs just after
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 250);
}
