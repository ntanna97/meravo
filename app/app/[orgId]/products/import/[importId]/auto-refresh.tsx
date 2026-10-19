"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Re-checks the import every few seconds while the kitchen is still working.
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [active, router]);
  return null;
}
