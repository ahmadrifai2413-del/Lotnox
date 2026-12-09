'use client';

import { useEffect, useRef, useState } from 'react';

export function useViewportReveal<T extends HTMLElement>(threshold = 0.2) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) setInView(false);
      else if (entry.intersectionRatio >= threshold) setInView(true);
    }, { threshold: [0, threshold] });
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, inView };
}
