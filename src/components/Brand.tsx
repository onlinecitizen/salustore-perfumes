export function BrandMark({ className = 'size-9', logo }: { className?: string; logo?: boolean }) {
  if (logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/api/logo" alt="" className={`${className} rounded-xl object-cover`} />;
  }
  return (
    <div className={`${className} grid place-items-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-600 text-plum-950 shadow-inner`} aria-hidden>
      <svg viewBox="0 0 24 24" className="size-[60%]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2h4v3h-4z" />
        <path d="M9 5h6l1 3H8z" />
        <rect x="6" y="8" width="12" height="13" rx="3" />
        <path d="M9.5 13.5c1.5-1 3.5-1 5 0" />
      </svg>
    </div>
  );
}

export function BrandName({ name, light }: { name: string; light?: boolean }) {
  const [first, ...rest] = name.split(' ');
  return (
    <span className={`font-display leading-tight ${light ? 'text-white' : 'text-plum-950'}`}>
      <span className="block text-[15px] font-semibold tracking-[0.14em]">{first}</span>
      {rest.length > 0 && <span className={`block text-[10px] font-medium tracking-[0.35em] ${light ? 'text-gold-300' : 'text-gold-600'}`}>{rest.join(' ')}</span>}
    </span>
  );
}
