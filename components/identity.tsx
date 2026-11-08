import Link from "next/link";

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Meravo home"
      className={`wordmark ${light ? "wordmark-light" : ""}`}
    >
      <svg
        className="brand-rosette"
        viewBox="0 0 40 40"
        fill="currentColor"
        aria-hidden="true"
      >
        <ellipse cx="20" cy="10" rx="5" ry="10" />
        <ellipse cx="20" cy="30" rx="5" ry="10" />
        <ellipse cx="10" cy="20" rx="10" ry="5" />
        <ellipse cx="30" cy="20" rx="10" ry="5" />
        <ellipse cx="20" cy="20" rx="4" ry="14" transform="rotate(45 20 20)" />
        <ellipse cx="20" cy="20" rx="4" ry="14" transform="rotate(-45 20 20)" />
      </svg>
      meravo
    </Link>
  );
}

export function Icon({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  const paths: Record<string, React.ReactNode> = {
    connections: (
      <>
        <path
          d="m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"
          transform="translate(0 0) scale(.92)"
        />
      </>
    ),
    today: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    products: (
      <>
        <path d="m12 3 9 5-9 5-9-5 9-5Z" />
        <path d="M3 8v9l9 5 9-5V8M12 13v9M7 5.8l9 5" />
      </>
    ),
    library: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="m10 8 5 4-5 4V8Z" />
      </>
    ),
    tests: (
      <>
        <path d="M8 3h8M10 3v7L4 19a1.4 1.4 0 0 0 1 2h14a1.4 1.4 0 0 0 1-2l-6-9V3M7 15h10" />
      </>
    ),
    creators: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5" />
      </>
    ),
    economics: (
      <>
        <path d="M4 3v17h17M8 15v-4M13 15V6M18 15V9" />
      </>
    ),
    brand: (
      <>
        <path d="M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    review: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    arrow: (
      <>
        <path d="M4 12h15m-6-6 6 6-6 6" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m7 10 5 5 5-5" />,
    skills: (
      <>
        <path d="M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.4 7.2 17.9l.9-5.4-3.9-3.8 5.4-.8L12 3Z" />
      </>
    ),
    "skills/data": (
      <>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
      </>
    ),
    data: (
      <>
        <path d="M12 15V4m-4 4 4-4 4 4" />
        <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
      </>
    ),
    market: (
      <>
        <path d="M4 20V4M4 20h16" />
        <path d="m7 15 4-4 3 3 5-6" />
      </>
    ),
    discover: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="m15 9-2 4-4 2 2-4z" />
      </>
    ),
    "launch/priority": (
      <>
        <path d="M10 6h10M10 12h7M10 18h4" />
        <path d="M4 5l1.5 1.5L4 8M4 11l1.5 1.5L4 14M4 17l1.5 1.5L4 20" />
      </>
    ),
    launch: (
      <>
        <path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2" />
        <path d="M9 15 6 12c1-4 4.5-8.5 12-9-.5 7.5-5 11-9 12Z" />
        <circle cx="14.5" cy="9.5" r="1.5" />
      </>
    ),
    teardown: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M8 4v5M13 4v5M18 4v5M10 13l4 2.5-4 2.5z" />
      </>
    ),
    briefs: (
      <>
        <path d="M6 3h9l3 3v15H6z" />
        <path d="M14 3v4h4M9 11h6M9 15h6M9 19h3" />
      </>
    ),
  };
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.arrow}
    </svg>
  );
}
