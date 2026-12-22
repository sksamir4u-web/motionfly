export function MotionMark({
  className = 'h-8 w-8',
  animated = true,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 64 56"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="mfWingGrad" x1="2" y1="6" x2="60" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4338F5" />
          <stop offset="100%" stopColor="#3423DD" />
        </linearGradient>
      </defs>
      {/* Winged forward play-arrow mark matching MotionFly AI brand */}
      <g className={animated ? 'animate-logo-play' : undefined} style={{ transformOrigin: '32px 28px' }}>
        <path
          d="M3 4C12 7.5 22 10.5 34 11.5C47 12.6 59 17.8 59 28C59 38.2 47 43.4 34 44.5C22 45.5 12 48.5 3 52C7.8 43.2 13.5 36.2 21.5 33.4L29 31L29 25L21.5 22.6C13.5 19.8 7.8 12.8 3 4Z"
          fill="url(#mfWingGrad)"
        />
        {/* Crisp white center forward arrow / play triangle cutout */}
        <path
          d="M17 24.4L31.5 26.8L30.2 21.2C30.1 20.6 30.7 20.1 31.3 20.4L47.5 27.3C48.2 27.6 48.2 28.4 47.5 28.7L31.3 35.6C30.7 35.9 30.1 35.4 30.2 34.8L31.5 29.2L17 31.6C21 29.2 22.5 28 22.5 28C22.5 28 21 26.8 17 24.4Z"
          fill="#FFFFFF"
        />
      </g>
    </svg>
  );
}

export function BrandLogo({
  iconClassName = 'h-7 w-8',
  textClassName = 'text-[18px]',
  animated = true,
}: {
  iconClassName?: string;
  textClassName?: string;
  animated?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
      <MotionMark className={iconClassName} animated={animated} />
      <span className={`font-display font-extrabold tracking-[-0.03em] leading-none ${textClassName}`}>
        <span className="text-[#070E23]">MotionFly</span>{' '}
        <span className="text-[#3B2AE8]">AI</span>
      </span>
    </span>
  );
}
