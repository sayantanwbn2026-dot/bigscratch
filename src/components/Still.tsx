import { useEffect, useRef, type Ref } from "react";

/* A picture that is ready before it is needed. It is fetched and decoded away from the page's
   own thread while the page is quiet, at exactly the size it is shown, and then kept, so a
   section slides in without a pause. (An <img> is decoded and sent to the graphics chip on the
   first frame it shows, which is the middle of the scroll.) Size it with CSS. */
const files = new Map<string, Promise<Blob>>();
const file = (src: string) => {
  let f = files.get(src);
  if (!f) files.set(src, (f = fetch(src).then((r) => r.blob())));
  return f;
};
const whenQuiet = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));

export default function Still({ src, className, ref }: { src: string; className?: string; ref?: Ref<HTMLCanvasElement> }) {
  const own = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = own.current!;
    let run = 0;
    const paint = async (w: number, h: number) => {
      const mine = ++run;
      try {
        const bmp = await createImageBitmap(await file(src), { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
        if (mine !== run) return bmp.close();
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("bitmaprenderer")!.transferFromImageBitmap(bmp);
      } catch {
        if (mine === run) canvas.style.background = `url(${src}) center / 100% 100% no-repeat`; /* let CSS draw it */
      }
    };
    let key = "";
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.offsetWidth * dpr);
      const h = Math.round(canvas.offsetHeight * dpr);
      if (!w || !h || key === `${w} ${h}`) return;
      const first = !key;
      key = `${w} ${h}`;
      if (first) whenQuiet(() => key === `${w} ${h}` && void paint(w, h));
      else void paint(w, h);
    });
    ro.observe(canvas);
    return () => {
      run++;
      ro.disconnect();
    };
  }, [src]);
  return (
    <canvas
      ref={(el) => {
        own.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      className={className}
      width={1}
      height={1}
      aria-hidden
    />
  );
}
