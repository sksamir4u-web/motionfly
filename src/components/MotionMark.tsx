export function MotionMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="32" height="32" rx="9" fill="#3730A3" />
      <path
        d="M8.5 21.5L13.5 10.5L17.5 17.5L23.5 9.5"
        stroke="#FAF9F6"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 9.5H23.5V13.5"
        stroke="#FAF9F6"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8.5" cy="21.5" r="2.2" fill="#A5B4FC" />
    </svg>
  );
}
