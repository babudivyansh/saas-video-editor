// setPointerCapture throws a NotFoundError when the pointer is already gone
// (a touch ended, a pen left range, a synthetic event). Thrown inside a
// pointerdown handler it aborted the rest of the handler — the ruler didn't
// seek, a drag didn't start. Capture is a nicety; never let it break the
// gesture.
export function capturePointer(el: Element | null | undefined, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    // no active pointer with that id: carry on uncaptured
  }
}
