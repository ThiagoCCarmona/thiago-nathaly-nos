interface BrandMarkProps {
  size?: number;
  className?: string;
  showWordmark?: boolean;
}

/**
 * Geometric inline `nós+` SVG mark mirroring `public/logo.svg` verbatim.
 */
export function BrandMark({
  size = 32,
  className = '',
  showWordmark = false,
}: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={size}
        height={size}
        role="img"
        aria-label="nós+"
        className="shrink-0"
      >
        <rect
          x="0"
          y="0"
          width="512"
          height="512"
          rx="112"
          fill="#050507"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="12"
        />
        <g transform="translate(0 -6)">
          <path
            fill="#FAFAFC"
            d="M94 161a10 10 0 0 1 10-10h30a10 10 0 0 1 10 10v30.5C157.8 164.8 179.4 151 206 151c49.6 0 86 38.2 86 96v116a10 10 0 0 1-10 10h-30a10 10 0 0 1-10-10V247c0-29.8-20.2-50-48.5-50-29.2 0-49.5 21.8-49.5 52v114a10 10 0 0 1-10 10h-30a10 10 0 0 1-10-10V161Z"
          />
          <rect x="328" y="182" width="90" height="36" rx="18" fill="#FF4D94" />
          <rect x="355" y="155" width="36" height="90" rx="18" fill="#FF4D94" />
        </g>
      </svg>
      {showWordmark ? (
        <span className="font-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Nós
        </span>
      ) : null}
    </span>
  );
}
