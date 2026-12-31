import { useEffect, useRef } from "react";
import { SECTIONS, locate, sectionEnd, type SectionId } from "./journey";

/* Right-edge progress: one tick per section, filling as you move through it.
   Names show on hover, and for a moment whenever a new section arrives. */
export default function ChapterRail({ ready, section, onGo }: { ready: boolean; section: SectionId; onGo: (id: SectionId) => void }) {
  const fills = useRef<(HTMLElement | null)[]>([]);
  const railRef = useRef<HTMLElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const write = () => {
      const at = locate(window.scrollY);
      const cur = SECTIONS.findIndex((s) => s.id === at.section);
      if (lineRef.current) lineRef.current.style.transform = `scaleX(${(window.scrollY / Math.max(1, sectionEnd())).toFixed(4)})`;
      fills.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${(i < cur ? 1 : i > cur ? 0 : at.progress).toFixed(3)})`;
      });
    };
    write();
    window.addEventListener("scroll", write, { passive: true });
    window.addEventListener("resize", write);
    return () => {
      window.removeEventListener("scroll", write);
      window.removeEventListener("resize", write);
    };
  }, []);

  useEffect(() => {
    const el = railRef.current;
    if (!el || !ready) return;
    el.dataset.flash = "true";
    const t = window.setTimeout(() => (el.dataset.flash = "false"), 1800);
    return () => window.clearTimeout(t);
  }, [section, ready]);

  return (
    <>
    <div ref={lineRef} className="story-line" data-ready={ready} aria-hidden />
    <nav ref={railRef} className="chapter-rail" data-ready={ready} aria-label="Sections">
      {SECTIONS.map((s, i) => (
        <button key={s.id} data-on={s.id === section} aria-current={s.id === section ? "true" : undefined} onClick={() => onGo(s.id)}>
          <span>{s.label}</span>
          <i>
            <b
              ref={(el) => {
                fills.current[i] = el;
              }}
            />
          </i>
        </button>
      ))}
    </nav>
    </>
  );
}
