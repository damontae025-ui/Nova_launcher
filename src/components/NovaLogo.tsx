export function NovaLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="nova-prism-grad" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
            <stop stopColor="#c084fc" />
            <stop offset="0.52" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#5b21b6" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="28" height="28" rx="8" fill="#161124" stroke="rgba(192,132,252,0.4)" strokeWidth="1.25" />
        <path d="M16 6L24.5 11.2V20.8L16 26L7.5 20.8V11.2L16 6Z" fill="url(#nova-prism-grad)" fillOpacity="0.22" stroke="url(#nova-prism-grad)" strokeWidth="1.6" />
        <path d="M16 6L24.5 11.2L16 16.4L7.5 11.2L16 6Z" fill="url(#nova-prism-grad)" fillOpacity="0.65" />
        <path d="M16 16.4V26" stroke="#e9d5ff" strokeWidth="1.2" strokeOpacity="0.7" />
      </svg>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight text-[#f5f3fa]">
          NOVA
        </span>
      )}
    </span>
  );
}
