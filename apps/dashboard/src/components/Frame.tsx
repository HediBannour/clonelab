import { type Ref, useEffect, useRef, useState } from "react";

interface Props { src: string; title: string; /** Changes when the component should start again. */ turn?: number; onReady?: (frame: HTMLIFrameElement) => void; /** Waits until it is really in view, for what plays only once. */ patient?: boolean; /** The frame itself, as soon as it exists. */ element?: Ref<HTMLIFrameElement> }

/** Loads a running component when it is about to be seen. */
export function Frame({ src, title, turn = 0, onReady, patient = false, element }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!holder.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setSeen(true); observer.disconnect(); }
    }, patient ? { threshold: 0.5 } : { rootMargin: "300px" });
    observer.observe(holder.current);
    return () => observer.disconnect();
  }, [patient]);
  return (
    <div className="frame" ref={holder}>
      {seen && <iframe ref={element} key={`${src}${turn}`} src={src} title={title} onLoad={(event) => onReady?.(event.currentTarget)} />}
    </div>
  );
}
