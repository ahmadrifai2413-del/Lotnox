import Image from 'next/image';

export function Brand({ href = '/', label = 'Lotnox home' }: { href?: string; label?: string }) {
  return (
    <a className="brand" href={href} aria-label={label}>
      <Image className="brand-mark" src="/lotnox.svg" alt="" width={34} height={34} unoptimized />
      <span>Lotnox</span>
    </a>
  );
}
