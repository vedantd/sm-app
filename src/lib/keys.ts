/** -1 or +1 for a plain Left/Right arrow press, 0 otherwise or while typing in a field or dialog. */
export function arrowDelta(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    (event.target instanceof HTMLElement &&
      (event.target.isContentEditable ||
        event.target.closest("input, select, textarea, [role=dialog]")))
  )
    return 0;
  return event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
}
