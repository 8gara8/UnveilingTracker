"use client";
// STUB (foundation): lane pages replaces this file. The masthead's two tab rows (SPEC §7 "Page frame"): the sibling row and the main row,
// the current tab marked by `activeHref(usePathname(), items)`; mono 11 px caps, 44 px tall, scrolling sideways. One of the two client
// components. Props: components/layout/props.ts. The stub lists the links and marks the current one, with no styling of the final design.
//
// Pattern: Cyber's components/layout/TabBar.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import { usePathname } from "next/navigation";
import { activeHref, type TabBarProps } from "./props";

export function TabBar({ variant, label, items, pathname }: TabBarProps) {
  const current = usePathname();
  const active = variant === "main" ? activeHref(pathname ?? current ?? "/", items) : null;
  return (
    <nav aria-label={label} data-todo="pages" className="flex overflow-x-auto font-mono text-[11px] uppercase tracking-[0.16em]">
      {items.map((item) => {
        const here = variant === "main" ? item.href === active : item.current === true;
        return (
          <a key={item.href} href={item.href} aria-current={here ? (variant === "main" ? "page" : "true") : undefined} className="tap flex items-center px-3">
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}
