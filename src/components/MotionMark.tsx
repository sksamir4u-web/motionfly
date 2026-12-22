export function MotionMark({
  className = 'h-8 w-8',
  animated = true,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="amfGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="55%" stopColor="#3730A3" />
          <stop offset="100%" stopColor="#0D9488" />
        </linearGradient>
        <linearGradient id="amfPlay" x1="15" y1="12" x2="29" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#amfGrad)" />
      {/* Subtle video frame corners */}
      <path
        d="M9 13V10.5C9 9.67 9.67 9 10.5 9H13M27 9H29.5C30.33 9 31 9.67 31 10.5V13M31 27V29.5C31 30.33 30.33 31 29.5 31H27M13 31H10.5C9.67 31 9 30.33 9 29.5V27"
        stroke="rgba(255,255,255,0.42)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Animated Play / Motion Fly Wing */}
      <g className={animated ? 'animate-logo-play' : undefined} style={{ transformOrigin: '20px 20px' }}>
        <path
          d="M15.5 13.4C15.5 12.45 16.54 11.88 17.34 12.39L27.2 18.99C27.93 19.47 27.93 20.53 27.2 21.01L17.34 27.61C16.54 28.12 15.5 27.55 15.5 26.6V13.4Z"
          fill="url(#amfPlay)"
        />
      </g>
      <circle cx="29" cy="11" r="2.2" fill="#F59E0B" />
    </svg>
  );
}
