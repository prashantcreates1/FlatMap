export function bindImageGestures(element: HTMLElement, zoom: () => number,
  changeZoom: (value: number, anchor: { x: number; y: number }) => void) {
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = false;
  let suppressClick = false;
  let origin: { x: number; y: number } | undefined;
  let pinch = 0;

  const clamp = (value: number) => Math.min(2, Math.max(1, value));
  const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const distance = () => {
    const [a, b] = pointers.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  function wheel(event: WheelEvent) {
    if (!event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1);
    changeZoom(clamp(zoom() * Math.exp(-delta * .0025)), { x: event.clientX, y: event.clientY });
  }
  function down(event: PointerEvent) {
    if (event.button !== 0) return;
    if (!pointers.size) suppressClick = false;
    if (event.target instanceof Element && event.target.closest('a,button')) return;
    if (!pointers.size) {
      origin = point(event);
      moved = false;
    }
    pointers.set(event.pointerId, point(event));
    if (pointers.size === 2) {
      pinch = distance();
      moved = true;
    }
  }
  function move(event: PointerEvent) {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    pointers.set(event.pointerId, point(event));
    if (pointers.size === 2) {
      const [a, b] = pointers.values();
      const span = distance();
      if (pinch > 0 && span > 0) changeZoom(clamp(zoom() * span / pinch), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      pinch = span;
      return;
    }
    if (pointers.size !== 1 || zoom() <= 1) return;
    if (!moved && origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 5) return;
    if (!element.hasPointerCapture(event.pointerId) && event.isTrusted) element.setPointerCapture(event.pointerId);
    moved = true;
    element.scrollBy(previous.x - event.clientX, previous.y - event.clientY);
  }
  function up(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    pinch = 0;
    if (!pointers.size) suppressClick = moved;
  }
  function click(event: MouseEvent) {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function key(event: KeyboardEvent) {
    if (event.target !== element || !['+', '=', '-', '0'].includes(event.key)) return;
    event.preventDefault();
    const bounds = element.getBoundingClientRect();
    changeZoom(event.key === '0' ? 1 : clamp(zoom() + (event.key === '-' ? -.25 : .25)),
      { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
  }

  element.addEventListener('wheel', wheel, { passive: false });
  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', up);
  element.addEventListener('lostpointercapture', up);
  element.addEventListener('pointerleave', up);
  element.addEventListener('click', click, true);
  element.addEventListener('keydown', key);
  return () => {
    element.removeEventListener('wheel', wheel);
    element.removeEventListener('pointerdown', down);
    element.removeEventListener('pointermove', move);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', up);
    element.removeEventListener('lostpointercapture', up);
    element.removeEventListener('pointerleave', up);
    element.removeEventListener('click', click, true);
    element.removeEventListener('keydown', key);
  };
}
