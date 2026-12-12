export default function BriefReadyMark() {
  return (
    <span className="br-brand-mark" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M7 4.75h7.25L19 9.5v9.75H7V4.75Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M14 5v4.5h4.5M9.5 12h5M9.5 15h3"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="17.5" cy="17.25" r="3" fill="var(--br-color-cyan)" />
        <path
          d="m16.25 17.25.85.85 1.65-1.8"
          stroke="var(--br-color-page)"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
