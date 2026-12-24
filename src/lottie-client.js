// Plays every [data-lottie] box while it is on screen (lottie-web's light build, which runs no expressions from the file).
(() => {
  if (!window.lottie || !('IntersectionObserver' in window)) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const players = new WeakMap();
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      let a = players.get(target);
      if (!a && isIntersecting) {
        a = lottie.loadAnimation({ container: target, renderer: 'svg', loop: true, autoplay: !still, path: target.dataset.lottie });
        a.addEventListener('data_failed', () => { target.textContent = 'no preview'; });
        a.addEventListener('DOMLoaded', () => { if (still) a.goToAndStop(a.totalFrames / 2, true); });
        players.set(target, a);
      }
      // reduced motion: a still middle frame until it is hovered
      if (a && !still) a[isIntersecting ? 'play' : 'pause']();
    }
  }, { rootMargin: '200px' });
  for (const el of document.querySelectorAll('[data-lottie]')) {
    seen.observe(el);
    if (still) { el.addEventListener('pointerenter', () => players.get(el)?.play()); el.addEventListener('pointerleave', () => players.get(el)?.pause()); }
  }
})();
