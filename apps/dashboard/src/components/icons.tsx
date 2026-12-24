import type { SVGProps } from "react";

const Icon = (props: SVGProps<SVGSVGElement>) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props} />;

export const CopyIcon = () => <Icon><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 2.5h-6a2 2 0 0 0-2 2v6" /></Icon>;
export const DoneIcon = () => <Icon><path d="M3 8.5l3.2 3L13 4.5" /></Icon>;
export const CloseIcon = () => <Icon><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></Icon>;
export const StarIcon = () => <Icon><path d="M8 1.9l1.85 3.86 4.2.56-3.08 2.94.77 4.2L8 11.4l-3.74 2.06.77-4.2L1.95 6.32l4.2-.56z" /></Icon>;
export const ImageIcon = () => <Icon><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M2.5 11l3-3 2.5 2.5M8 9.5l1.8-1.7 3.7 3.4" /></Icon>;
export const XIcon = () => <Icon strokeWidth="1.7"><path d="M2.5 2.5h2.6l8.4 11h-2.6zM13 2.5L8.9 7M7 9l-4 4.5" /></Icon>;
export const ReplayIcon = () => <Icon><path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.2v2.9h-2.9" /></Icon>;
export const Mark = () => <Icon width="22" height="22" viewBox="0 0 22 22" strokeWidth="1.8"><path d="M3.5 17.5C8.5 17.5 8 4.5 18.5 4.5" /><circle cx="3.5" cy="17.5" r="1.6" fill="currentColor" stroke="none" /><circle cx="18.5" cy="4.5" r="1.6" fill="currentColor" stroke="none" /></Icon>;

/** Simple drawings that point to the two assistants. They are not the official logos. */
export const ClaudeGlyph = () => (
  <Icon width="18" height="18" viewBox="0 0 18 18" strokeWidth="1.7">
    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => {
      const angle = (i * Math.PI) / 5 + 0.2;
      const far = i % 2 ? 6.4 : 7.6;
      const at = (r: number) => `${(9 + Math.cos(angle) * r).toFixed(2)} ${(9 + Math.sin(angle) * r).toFixed(2)}`;
      return <path key={i} d={`M${at(1.6)}L${at(far)}`} />;
    })}
  </Icon>
);
export const ChatGptGlyph = () => (
  <Icon width="18" height="18" viewBox="0 0 18 18" strokeWidth="1.3">
    {[0, 60, 120].map((angle) => <rect key={angle} x="5.6" y="1.6" width="6.8" height="14.8" rx="3.4" transform={`rotate(${angle} 9 9)`} />)}
  </Icon>
);
