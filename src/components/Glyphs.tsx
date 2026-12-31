import type { CSSProperties } from "react";

/* concave four-point star used for the logo mark */
export const Sparkle = ({ className = "", style }: { className?: string; style?: CSSProperties }) => (
  <svg viewBox="0 0 24 24" className={className} style={style} fill="currentColor" aria-hidden>
    <path d="M12 0C12.9 8.6 15.4 11.1 24 12C15.4 12.9 12.9 15.4 12 24C11.1 15.4 8.6 12.9 0 12C8.6 11.1 11.1 8.6 12 0Z" />
  </svg>
);
