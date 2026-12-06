// The preview-data banner (SPEC §7 "Page frame" `SampleBanner`, §6 "Content loading"): a `role="note"` strip reading `banner.sample`
// ("Preview data, not the published brief") and then the content folder in mono. `PageFrame` shows it, and the layout's metadata sets
// robots noindex, only in sample mode, that is when `isSampleData()` of lib/site.ts says the folder is under `fixtures/`: the Vercel
// preview and `npm run dev:sample`. The words and the folder are props (`sampleBannerProps()` of ./frame.ts); colours are the
// `--sample-bg` and `--sample-fg` tokens. Server component.
//
// Cyber's components/layout/SampleBanner.tsx at the fork commit 3ced1fb, adapted: the words come in as a prop read from
// lib/page-text.ts, and the colours are Tailwind utilities for the two tokens instead of an inline style.
import type { SampleBannerProps } from "./props";

export function SampleBanner({ dir, text }: SampleBannerProps) {
  return (
    <div role="note" className="bg-sample-bg px-4 py-2 text-center font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-sample-fg [overflow-wrap:anywhere]">
      {text} · <span className="font-mono font-normal normal-case tracking-normal">{dir}</span>
    </div>
  );
}
