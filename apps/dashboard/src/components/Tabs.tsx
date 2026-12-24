import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";

interface Props<T extends string> { label: string; items: readonly { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void; panelId: string; className?: string; /** One under the other, where there is room for it. */ vertical?: boolean }

/** Arrow keys move between tabs, as the ARIA pattern asks. The caller renders the panel. */
export function Tabs<T extends string>({ label, items, value, onChange, panelId, className = "", vertical = false }: Props<T>) {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const at = items.findIndex((item) => item.id === value);
    const last = items.length - 1;
    const [after, before] = [at === last ? 0 : at + 1, at === 0 ? last : at - 1];
    const next = { ArrowRight: after, ArrowLeft: before, ...(vertical && { ArrowDown: after, ArrowUp: before }), Home: 0, End: last }[event.key];
    const item = next === undefined ? undefined : items[next];
    if (!item || next === undefined) return;
    event.preventDefault();
    onChange(item.id);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className={`tabs ${className}`} role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>
      {items.map((item) => (
        <button key={item.id} type="button" role="tab" id={`${base}${item.id}`} aria-selected={item.id === value} aria-controls={panelId} tabIndex={item.id === value ? 0 : -1} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}
