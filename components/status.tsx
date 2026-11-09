import type { ReactNode } from "react";

export type Tone = "urgent" | "good" | "warn" | "info" | "accent" | "neutral";

/**
 * A status as a coloured word with a small dot, never a pill.
 * urgent = red, good = green, warn = amber, info = blue, accent = plum, neutral = grey.
 */
export function Status({ tone = "neutral", children, className = "", title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={`status-word ${className}`} data-tone={tone} title={title}>
      {children}
    </span>
  );
}
