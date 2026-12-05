export type WordBox = {
  left: number;
  right: number;
  top: number;
  height: number;
};

function place(element: HTMLElement, bounds: WordBox) {
  element.style.left = `${bounds.left}px`;
  element.style.top = `${bounds.top}px`;
  element.style.width = `${bounds.right - bounds.left}px`;
  element.style.height = `${bounds.height}px`;
}

/** Keep the incoming word fully covered while its ink settles into place. */
export function readingInk(ink: HTMLElement, release: HTMLElement) {
  let arrival: Animation | undefined;
  let departure: Animation | undefined;

  function clear() {
    arrival?.cancel();
    departure?.cancel();
    arrival = departure = undefined;
    ink.style.opacity = "0";
  }

  function draw(
    target: WordBox,
    transition?: { box: WordBox; elapsed: number },
    coordinates: (rect: DOMRect) => WordBox = (rect) => rect,
  ) {
    const old = transition?.box;
    const sameLine =
      old && Math.abs(target.top - old.top) < target.height * 0.4;
    const forward =
      sameLine &&
      target.left >= old.right - 1 &&
      target.left - old.right < target.height * 1.5;
    const backward =
      sameLine &&
      target.right <= old.left + 1 &&
      old.left - target.right < target.height * 1.5;
    // Release the actual visible surface when the preceding handover is still running.
    const departing =
      old && ink.style.opacity === "1"
        ? coordinates(ink.getBoundingClientRect())
        : null;
    clear();
    place(ink, target);
    ink.style.opacity = "1";
    const width = target.right - target.left;
    const duration = transition
      ? Math.min(240, Math.max(95, transition.elapsed * 0.7))
      : 130;
    const timing = { duration, easing: "cubic-bezier(0.25, 0.72, 0.25, 1)" };
    if ((forward || backward) && width > 0) {
      const extension = Math.min(30, target.height * 1.3, width * 0.6);
      ink.style.transformOrigin = forward ? "right center" : "left center";
      arrival = ink.animate(
        [
          { transform: `scaleX(${1 + extension / width})` },
          { transform: "scaleX(1)" },
        ],
        timing,
      );
      if (departing) {
        const edge = forward ? target.left : target.right;
        const released = {
          ...departing,
          left: forward ? departing.left : edge,
          right: forward ? edge : departing.right,
        };
        if (released.right > released.left) {
          place(release, released);
          release.style.transformOrigin = forward
            ? "right center"
            : "left center";
          release.style.backgroundColor = "transparent";
          release.style.backgroundImage = forward
            ? "linear-gradient(to right, transparent, #e5c59a 72%)"
            : "linear-gradient(to left, transparent, #e5c59a 72%)";
          departure = release.animate(
            [
              { transform: "scaleX(1)", opacity: 0.48 },
              { transform: "scaleX(0.04)", opacity: 0 },
            ],
            timing,
          );
        }
      }
    } else if (old && Math.abs(target.top - old.top) < target.height * 2.5) {
      // Reform locally at a line break so ink never crosses unrelated text.
      ink.style.transformOrigin = "center";
      arrival = ink.animate(
        [{ transform: "scale(1.025, 1.12)" }, { transform: "scale(1, 1)" }],
        timing,
      );
      if (departing) {
        place(release, departing);
        release.style.backgroundImage = "none";
        release.style.backgroundColor = "#e5c59a";
        release.style.transformOrigin = "center";
        departure = release.animate(
          [
            { transform: "scaleY(1)", opacity: 0.32 },
            { transform: "scaleY(0.8)", opacity: 0 },
          ],
          { ...timing, duration: Math.min(140, duration) },
        );
      }
    }
  }

  return { clear, draw };
}
