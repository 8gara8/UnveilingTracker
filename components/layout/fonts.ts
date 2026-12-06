// The three fonts of the site (SPEC Appendix A.4), loaded once through `next/font/google`: Newsreader (the wordmark, headings and
// prose), IBM Plex Sans (labels and the interface) and IBM Plex Mono (chips, ids and numbers). Both the root layout and the global 404
// page put `fontClassNames` on `<html>`; the CSS variables they name are the ones `app/globals.css` reads. Server code (the font loader
// runs in Next's compiler). Owner: P4 foundation; the lanes use it and none edits it.
//
// Cyber's app/layout.tsx at the fork commit 3ced1fb, adapted: its font calls moved to one module, since this project has two files that
// must render `<html>` (the layout and `app/global-not-found.tsx`), and the families are this project's.
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";

const newsreader = Newsreader({ subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"], variable: "--font-newsreader", display: "swap" });
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex-sans", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex-mono", display: "swap" });

/** The class names of the three fonts' CSS variables, for the `className` of `<html>`. */
export const fontClassNames = `${newsreader.variable} ${plexSans.variable} ${plexMono.variable}`;
