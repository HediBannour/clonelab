import { bezierAt, type ComponentSpec, curveOfSpec, mountCurveEditor, springAt, springSettleMs, type Tune, tuneOf } from "@clonelab/core/light";
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef } from "react";

interface Props {
  spec: ComponentSpec;
  /** Runs the CSS version. The editor drives it with messages, and never touches GSAP: its licence does not allow it in a visual editor. */
  frame: RefObject<HTMLIFrameElement | null>;
  onChange: (tune: Tune | null) => void;
  /** Someone started to use it, even if nothing changed yet. */
  onUse?: () => void;
  children?: ReactNode;
}

export function CurveEditor({ spec, frame, onChange, onUse, children }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const report = useEffectEvent(onChange);
  useEffect(() => {
    if (!host.current) return;
    const { points, durationMs } = curveOfSpec(spec);
    const editor = mountCurveEditor(host.current, {
      original: { points, durationMs },
      start: tuneOf(spec),
      exact: spec.motion.points === null,
      maths: { bezierAt, springAt, springSettleMs },
      frame: () => frame.current,
      onChange: (tune) => report(tune),
    });
    return editor.destroy;
  }, [spec, frame]);
  return (
    <section className="editor" aria-label="Shape the motion" onPointerDownCapture={onUse} onClickCapture={onUse} onInputCapture={onUse}>
      <div ref={host} />
      {children && <div className="editor-more">{children}</div>}
    </section>
  );
}
