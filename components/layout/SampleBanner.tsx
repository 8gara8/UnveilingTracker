// STUB (foundation): lane pages replaces this file. The preview-data banner (SPEC §7 "Page frame", Cyber's SampleBanner): a `role="note"`
// strip with the banner's words and the content folder in mono, in the `--sample-bg` and `--sample-fg` tokens. The layout shows it, with
// robots noindex, only in sample mode. Props: components/layout/props.ts.
//
// Pattern: Cyber's components/layout/SampleBanner.tsx at the fork commit 3ced1fb, which the pages lane adapts when it writes this file.
import type { SampleBannerProps } from "./props";

export function SampleBanner({ dir, text }: SampleBannerProps) {
  return (
    <div role="note" data-todo="pages" className="bg-sample-bg px-4 py-2 text-center font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-sample-fg [overflow-wrap:anywhere]">
      {text} · <span className="font-mono font-normal normal-case tracking-normal">{dir}</span>
    </div>
  );
}
