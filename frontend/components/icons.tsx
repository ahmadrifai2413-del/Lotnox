import type { SVGProps } from 'react';

type IconName = 'arrow' | 'downRight' | 'diagonal' | 'layers' | 'trend' | 'scale' | 'sliders' | 'reset' | 'pause' | 'play' | 'info' | 'check' | 'chevron' | 'wallet' | 'close' | 'back' | 'overview' | 'sidebar';

const paths: Record<IconName, React.ReactNode> = {
  arrow: <><path d="M4 8h8"/><path d="m9 4 4 4-4 4"/></>,
  downRight: <><path d="M4 4l8 8"/><path d="M6 12h6V6"/></>,
  diagonal: <><path d="M4 12 12 4"/><path d="M6 4h6v6"/></>,
  layers: <><path d="m2 5.5 6-3 6 3-6 3-6-3Z"/><path d="m2 8 6 3 6-3M2 10.5l6 3 6-3"/></>,
  trend: <><path d="M2.5 3v10.5H13"/><path d="m5 10 3-3 2 1 3-4"/><path d="M10.5 4H13v2.5"/></>,
  scale: <><path d="M8 2v11m-4 0h8M2.5 4.5h11M4 4.5 2 9h4L4 4.5Zm8 0L10 9h4l-2-4.5Z"/></>,
  sliders: <><path d="M3 2.5v4m0 3v4m5-11v6m0 3v2m5-11v2m0 3v6M1.5 6.5h3m2 5h3m2-7h3"/></>,
  reset: <><path d="M3 7.5a5 5 0 1 1 1.1 3.7"/><path d="M3 3.5v4h4"/></>,
  pause: <path d="M5.5 4v8m5-8v8"/>,
  play: <path d="M5.5 3.5 12 8l-6.5 4.5z"/>,
  info: <><circle cx="8" cy="8" r="5.75"/><path d="M8 7.5v3m0-5h.01"/></>,
  check: <path d="m3.5 8 3 3 6-6"/>,
  chevron: <path d="m4 6 4 4 4-4"/>,
  wallet: <><path d="M13.5 6V4.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5"/><path d="M14 6.5h-3a1.5 1.5 0 0 0 0 3h3z"/><path d="M11 8h.01"/></>,
  close: <path d="m4 4 8 8m0-8-8 8"/>,
  back: <path d="M12 8H4m4-4-4 4 4 4"/>,
  overview: <><rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M2.5 7h11m-7 0v6"/></>,
  sidebar: <><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11"/></>,
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}

