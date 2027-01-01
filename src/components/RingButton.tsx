import type { ReactNode } from "react";

/* The round button that opens the story (play) and closes it (rewind). */
export default function RingButton({ label, aria, onClick, children }: { label: string; aria?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className="ring-btn" aria-label={aria ?? label}>
      <span className="listen-ring">{children}</span>
      <span className="listen-label">{label}</span>
    </button>
  );
}
