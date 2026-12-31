import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Sparkle } from "../components/Glyphs";
import type { SectionId } from "./journey";
import { lockScroll } from "./smoothScroll";

/* Fixed site header. Links travel the page like winding a tape; the one for
   the section on screen stays lit. Phones get the same links behind a Menu button. */
export type NavTarget = "work" | "music" | "live" | "about" | "gallery" | "top";
const NAV: { id: NavTarget; section: SectionId | null }[] = [
  { id: "work", section: "archive" },
  { id: "music", section: "shelf" },
  { id: "live", section: null },
  { id: "about", section: "about" },
  { id: "gallery", section: "gallery" },
];

export default function Header({ ready, section, live, onNav }: { ready: boolean; section: SectionId; live: boolean; onNav: (to: NavTarget) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    lockScroll(true);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      lockScroll(false);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const go = (to: NavTarget) => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    onNav(to);
  };
  return (
    <motion.header
      className="site-header"
      initial={{ opacity: 0, y: -14 }}
      animate={ready ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 1, delay: 0.7, ease: [0.22, 1, 0.36, 1] }}
    >
      <a href="#top" onClick={go("top")} className="logo" aria-label="Roni Mukherjee, back to the start">
        <Sparkle className="logo-star" />
        <span>/ RM</span>
      </a>
      <nav id="site-nav" className="site-nav" data-open={open} aria-label="Main">
        {NAV.map(({ id, section: s }) => {
          const on = live ? id === "live" : s === section;
          return (
            <a key={id} href={`#${id}`} onClick={go(id)} className="nav-link" data-on={on} aria-current={on ? "true" : undefined}>
              <i>[</i>
              <span className="roll">
                <b>{id}</b>
                <b aria-hidden>{id}</b>
              </span>
              <i>]</i>
            </a>
          );
        })}
      </nav>
      <button className="menu-btn" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen(!open)}>
        <i>[</i> {open ? "Close" : "Menu"} <i>]</i>
      </button>
      <a href="#" onClick={(e) => e.preventDefault()} className="contact">
        <span className="roll">
          <b>Contact</b>
          <b aria-hidden>Contact</b>
        </span>
        <span className="contact-arrow" aria-hidden>
          ↗
        </span>
      </a>
    </motion.header>
  );
}
