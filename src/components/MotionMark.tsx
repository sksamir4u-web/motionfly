import { useId } from 'react';

export const ORIGINAL_LOGO_SRC = '/assets/aistudio/motionfly_AI_711089de.png';

export function MotionMark({
  className = 'h-7 w-9',
  animated = true,
}: {
  className?: string;
  animated?: boolean;
}) {
  const gradId = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 88 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={`mfWing-${gradId}`} x1="2" y1="6" x2="84" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B2FF2" />
          <stop offset="100%" stopColor="#3622DB" />
        </linearGradient>
      </defs>
      {/* Original MotionFly AI winged forward play mark */}
      <g className={animated ? 'animate-logo-play' : undefined} style={{ transformOrigin: '44px 32px' }}>
        <path
          d="M2 2C14.5 7.2 26.5 10.6 46 11.4C67.5 12.2 84 19.6 84 32C84 44.4 67.5 51.8 46 52.6C26.5 53.4 14.5 56.8 2 62C11.5 51.2 19.2 44.5 31.8 40.4C37.2 38.6 43 37.5 49 36.8L46.5 43.2C46.2 44 47 44.7 47.8 44.3L70.2 33.4C71.4 32.8 71.4 31.2 70.2 30.6L47.8 19.7C47 19.3 46.2 20 46.5 20.8L49 27.2C43 26.5 37.2 25.4 31.8 23.6C19.2 19.5 11.5 12.8 2 2Z"
          fill={`url(#mfWing-${gradId})`}
        />
        {/* Clean white forward arrow cutout matching user logo */}
        <path
          d="M17 28.6C27.5 29.2 38 30.1 48 31.2L45.4 20.4C45.2 19.5 46.1 18.8 46.9 19.2L71.2 31C72 31.4 72 32.6 71.2 33L46.9 44.8C46.1 45.2 45.2 44.5 45.4 43.6L48 32.8C38 33.9 27.5 34.8 17 35.4C24.5 33.4 28.5 32.2 28.5 32C28.5 31.8 24.5 30.6 17 28.6Z"
          fill="#FFFFFF"
        />
      </g>
    </svg>
  );
}

export function BrandLogo({
  imgClassName,
  iconClassName = 'h-7 w-8',
}: {
  imgClassName?: string;
  iconClassName?: string;
  textClassName?: string;
  animated?: boolean;
}) {
  return (
    <img
      src={ORIGINAL_LOGO_SRC}
      alt="MotionFly AI"
      loading="eager"
      decoding="async"
      draggable={false}
      className={`${imgClassName || iconClassName} w-auto max-w-[180px] object-contain select-none shrink-0 mix-blend-multiply`}
    />
  );
}
