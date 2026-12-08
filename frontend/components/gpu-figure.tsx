'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import drawing from '../assets/gpu-art.json';
import orbit from '../assets/gpu-orbit.json';
import { Icon } from './icons';
import { useReducedMotion } from './use-reduced-motion';
import { useViewportReveal } from './use-viewport-reveal';

type Pose = 'exploded' | 'assembled' | 'orbit' | 'returning';
const orbitDuration = 3800;

function paintOrbit(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, progress: number) {
  // Ease into and out of the turn, and land back on the opening SVG angle.
  const turn = progress - .35 * Math.sin(progress * 2 * Math.PI) / (2 * Math.PI);
  const frame = Math.round(turn * orbit.frames) % orbit.frames;
  const column = frame % orbit.columns;
  const row = Math.floor(frame / orbit.columns);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(atlas, column * orbit.width, row * orbit.height, orbit.width, orbit.height,
    orbit.x, orbit.y, orbit.width, orbit.height);
}

export function GpuFigure() {
  const [pose, setPose] = useState<Pose>('exploded');
  const [autoplay, setAutoplay] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [atlas, setAtlas] = useState<HTMLImageElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const orbitProgress = useRef(0);
  const hasMoved = useRef(false);
  const { ref, inView } = useViewportReveal<HTMLElement>(0.35);
  const reducedMotion = useReducedMotion();
  const stageId = useId();
  const exploded = pose === 'exploded';
  const turning = pose === 'orbit' || pose === 'returning';
  const active = inView && pageVisible && !reducedMotion;
  const playing = active && autoplay;
  const autoplayLabel = autoplay ? 'Pause GPU autoplay' : 'Resume GPU autoplay';
  const viewLabel = exploded ? 'Assemble' : 'Explode';

  useEffect(() => {
    const update = () => setPageVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (!playing || atlas) return;
    let cancelled = false;
    const image = new Image();
    image.src = '/gpu-orbit.webp';
    image.decode().then(() => {
      if (!cancelled) setAtlas(image);
    }).catch(() => {
      // The SVG assemble/explode cycle also works on its own.
    });
    return () => { cancelled = true; };
  }, [atlas, playing]);

  useEffect(() => {
    if (!playing || turning) return;
    const delay = exploded ? (hasMoved.current ? 2850 : 1450) : (atlas ? 1400 : 2450);
    const timer = window.setTimeout(() => {
      if (document.hidden) return;
      hasMoved.current = true;
      if (exploded) {
        setPose('assembled');
      } else if (atlas && canvas.current?.getContext('2d')) {
        orbitProgress.current = 0;
        setPose('orbit');
      } else {
        setPose('exploded');
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [atlas, exploded, playing, turning]);

  useLayoutEffect(() => {
    if (!turning || !atlas) return;
    const returning = pose === 'returning';
    if (reducedMotion || (returning && !active)) {
      setPose(returning ? 'exploded' : 'assembled');
      return;
    }

    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const from = orbitProgress.current;
    paintOrbit(ctx, atlas, from);
    if (!playing && !returning) return;

    // Manual explode brings the nearest starting angle back before lifting the parts.
    const to = returning && from < .5 ? 0 : 1;
    const duration = returning ? 160 + 800 * Math.abs(to - from) : (1 - from) * orbitDuration;
    let start: number | undefined;
    let frameId: number;
    const tick = (now: number) => {
      start ??= now;
      const progress = Math.min(1, (now - start) / duration);
      const eased = returning ? progress * progress * (3 - 2 * progress) : progress;
      orbitProgress.current = from + (to - from) * eased;
      if (progress === 1) {
        setPose('exploded');
      } else {
        paintOrbit(ctx, atlas, orbitProgress.current);
        frameId = window.requestAnimationFrame(tick);
      }
    };
    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [active, atlas, playing, pose, reducedMotion, turning]);

  function toggleView() {
    hasMoved.current = true;
    setAutoplay(false);
    setPose(exploded ? 'assembled' : turning ? 'returning' : 'exploded');
  }

  return (
    <figure className="gpu-figure iso" ref={ref} data-theme="light" data-exploded={exploded} data-turning={turning}>
      <div id={stageId} className="figure-stage">
        <div dangerouslySetInnerHTML={{ __html: drawing }} />
        <div className="gpu-orbit" aria-hidden="true">
          <div className="gpu-orbit-view">
            <canvas ref={canvas} width={orbit.stageWidth} height={orbit.y + orbit.height} />
          </div>
        </div>
      </div>
      <figcaption className="figure-bottom">
        <span className="figure-caption">
          <strong>H100 SXM module</strong>
          <small>{exploded ? 'Exploded view' : turning ? '360° view' : 'Assembled view'}</small>
        </span>
        <span className="figure-actions">
          <button type="button" className="figure-view-toggle" aria-controls={stageId} aria-label={viewLabel} title={viewLabel} onClick={toggleView}>
            <Icon name="layers" /><span>{viewLabel}</span>
          </button>
          <button type="button" className="figure-autoplay" aria-controls={stageId} aria-label={autoplayLabel} title={autoplayLabel} onClick={() => setAutoplay((current) => !current)}>
            <Icon name={autoplay ? 'pause' : 'play'} />
          </button>
        </span>
      </figcaption>
    </figure>
  );
}
