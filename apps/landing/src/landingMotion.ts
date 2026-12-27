interface MotionPreference extends EventTarget {
  readonly matches: boolean;
}

export function mountLandingMotion(
  doc: Document,
  browser: Window,
  preference: MotionPreference,
): () => void {
  let frame = 0;
  const root = doc.documentElement;
  const menu = doc.querySelector<HTMLDetailsElement>(".masthead-menu");
  const menuToggle = menu?.querySelector<HTMLElement>("summary");
  function dismissMenu(event: MouseEvent) {
    if (!menu?.open || !(event.target instanceof Element)) return;
    const selectedLink =
      menu.contains(event.target) && event.target.closest("a[href]");
    if (!selectedLink && menu.contains(event.target)) return;
    menu.open = false;
    if (selectedLink && event.detail === 0)
      menuToggle?.focus({ preventScroll: true });
  }
  function onMenuEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !menu?.open) return;
    menu.open = false;
    menuToggle?.focus({ preventScroll: true });
  }
  doc.addEventListener("click", dismissMenu);
  menu?.addEventListener("keydown", onMenuEscape);
  const elements = [...doc.querySelectorAll<HTMLElement>(".reveal")];
  const pending = new Set(elements);
  root.classList.add("motion-ready");
  function reveal(element: HTMLElement, immediate = false) {
    if (immediate) element.classList.add("reveal-immediate");
    element.classList.add("is-visible");
    pending.delete(element);
  }
  function revealReadingArea() {
    // A top-edge trigger also works for blocks taller than the viewport.
    // Recheck pending blocks on scroll so a fast jump cannot strand a reveal.
    const readingLine =
      browser.innerHeight * (browser.innerWidth <= 760 ? 0.72 : 0.65);
    const pageHeight = doc.documentElement.scrollHeight;
    const atEnd =
      pageHeight > 0 && browser.scrollY + browser.innerHeight >= pageHeight - 2;
    for (const element of pending) {
      const rect = element.getBoundingClientRect();
      if (
        preference.matches ||
        rect.top <= readingLine ||
        (atEnd && rect.top < browser.innerHeight && rect.bottom > 0)
      )
        reveal(element);
    }
  }
  function revealDestination(event: Event) {
    const target = event.target as Element | null;
    const group = target?.closest<HTMLElement>(".reveal");
    if (group) {
      reveal(group, true);
    }
    const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
    if (anchor?.hash) {
      const destination = doc.getElementById(anchor.hash.slice(1));
      for (const element of pending)
        if (
          destination?.contains(element) ||
          (destination && element.contains(destination))
        )
          reveal(element, true);
    }
  }
  doc.addEventListener("focusin", revealDestination);
  doc.addEventListener("click", revealDestination);
  function updateReveals() {
    frame = 0;
    revealReadingArea();
  }
  function scheduleReveals() {
    if (!frame) frame = browser.requestAnimationFrame(updateReveals);
  }
  preference.addEventListener("change", revealReadingArea);
  browser.addEventListener("scroll", scheduleReveals, { passive: true });
  browser.addEventListener("resize", scheduleReveals);
  updateReveals();
  let disposed = false;
  function onPageHide(event: PageTransitionEvent) {
    if (!event.persisted) dispose();
  }
  browser.addEventListener("pagehide", onPageHide);
  function dispose() {
    if (disposed) return;
    disposed = true;
    browser.removeEventListener("pagehide", onPageHide);
    preference.removeEventListener("change", revealReadingArea);
    doc.removeEventListener("focusin", revealDestination);
    doc.removeEventListener("click", revealDestination);
    doc.removeEventListener("click", dismissMenu);
    menu?.removeEventListener("keydown", onMenuEscape);
    pending.clear();
    browser.removeEventListener("scroll", scheduleReveals);
    browser.removeEventListener("resize", scheduleReveals);
    browser.cancelAnimationFrame(frame);
    root.classList.remove("motion-ready");
  }
  return dispose;
}
