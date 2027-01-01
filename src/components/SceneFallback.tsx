import { Component, useEffect, type ReactNode } from "react";
import { motion, useTransform, type MotionValue } from "framer-motion";

/* If the browser cannot start 3D (old device, graphics memory full) the rest of the site
   carries on: the cassette is shown as its photo, and scrolling moves in on its right hub (and, at the end, back out of its left one). */
export class SceneGuard extends Component<{ fallback: ReactNode; onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Portal = { x: MotionValue<number>; y: MotionValue<number>; r: MotionValue<number> };

export function FlatCassette({ scroll, portal, end }: { scroll: MotionValue<number>; portal: Portal; end?: boolean }) {
  const scale = useTransform(scroll, [0, 0.12, 1], [1, 1, 9]);
  const opacity = useTransform(scroll, [0.6, 0.9], [1, 0]);
  useEffect(() => {
    const open = (p: number) => {
      const t = Math.max(0, (p - 0.45) / 0.5);
      portal.x.set(window.innerWidth / 2);
      portal.y.set(window.innerHeight / 2);
      portal.r.set(p > 0.94 ? 1e5 : t * t * Math.hypot(window.innerWidth, window.innerHeight));
    };
    open(scroll.get());
    return scroll.on("change", open);
  }, [scroll, portal]);
  return (
    <div className="absolute inset-0 grid place-items-center" aria-hidden>
      <motion.img src="/models/cassette/face.webp" alt="" style={{ scale, opacity, rotate: end ? 7 : -7, transformOrigin: end ? "30% 45%" : "68% 45%" }} className="w-[min(1000px,100svh,92vw)]" />
    </div>
  );
}
