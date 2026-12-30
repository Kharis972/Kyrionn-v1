/** Logo texte KYRIONN suivi de la signature « by OBSYR CORP. ». */
export function BrandWordmark({ className = 'font-display text-lg font-bold' }: { className?: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className={`truncate ${className}`}>KYRIONN</span>
      <span className="shrink-0 whitespace-nowrap font-display text-[10px] font-medium italic tracking-wide text-primary sm:text-xs">by OBSYR CORP.</span>
    </span>
  )
}
