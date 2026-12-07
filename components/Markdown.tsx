// The renderer of routine/STYLE.md's sections for the Methodology page (SPEC §6 `/methodology`, §7 "Untrusted text" and the opening
// paragraph on `lib/markdown.ts`): it draws the blocks that `parseBlocks()` of lib/markdown.ts reads (paragraphs, nested bullet and
// numbered lists, tables, with bold, code and links inline) as React elements and text. Nothing the source holds becomes markup: `<`, `&`
// and quotes stay text, and there is no `dangerouslySetInnerHTML`. A link keeps its address only when it is a site path (`/...` or
// `#...`, never `//host` or `/\host`) or `safeHref()` of lib/urls.ts accepts it (https, no credentials, not a blocked host); any other
// link, `javascript:` and `data:` and plain `http:` ones included, shows as its text alone. Imported only by
// components/pages/MethodologyPage.tsx (tests/site.test.tsx and tests/site-layout.test.tsx pin it); it takes the types of
// lib/markdown.ts, never its code. Server component.
//
// Cyber's components/Markdown.tsx at the fork commit 3ced1fb, adapted: the renderer is Cyber's; a site path is read with this
// project's rule for site paths (no protocol-relative `//host` and no `/\host`, as `hrefFor()` of lib/i18n.ts reads them), and a table's
// scroll box takes the keyboard focus so that a phone's reader can scroll a wide table with the arrow keys. Its text is 14 px on a 24 px
// line, set by value and not by Tailwind's `text-sm` (14 px on a 20 px line), because a link in a paragraph, a list item or a table cell
// must sit on a line of at least 24 px (SPEC §7 Accessibility); tests/site.test.tsx "Link lines" holds it.
import type { Block, Inline } from "@/lib/markdown";
import { safeHref } from "@/lib/urls";

/** A path on this site or an anchor on the page: one slash then no second slash or backslash, no space or control character; or `#...`. */
const SITE_LINK = /^(?:\/(?![/\\])[^\s\u0000-\u001f\u007f]*|#[^\s\u0000-\u001f\u007f]*)$/;

/** The address to link, or null to show the text alone. */
function linkHref(href: string): string | null {
  return SITE_LINK.test(href) ? href : safeHref(href);
}

function Inlines({ content }: { content: Inline[] }) {
  return (
    <>
      {content.map((x, i) => {
        if (x.kind === "bold") return <strong key={i}>{x.text}</strong>;
        if (x.kind === "code") return <code key={i} className="bg-panel px-1 font-mono text-[0.9em]">{x.text}</code>;
        if (x.kind === "link") {
          const href = linkHref(x.href);
          return href ? <a key={i} href={href} rel="noopener noreferrer">{x.text}</a> : <span key={i}>{x.text}</span>;
        }
        return <span key={i}>{x.text}</span>;
      })}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "paragraph") return <p className="mt-2"><Inlines content={block.content} /></p>;
  if (block.kind === "list") {
    const List = block.ordered ? "ol" : "ul";
    return (
      <List className={`mt-2 space-y-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
        {block.items.map((item, i) => (
          <li key={i}>
            <Inlines content={item.content} />
            {item.children ? <BlockView block={item.children} /> : null}
          </li>
        ))}
      </List>
    );
  }
  return (
    <div className="mt-2 overflow-x-auto" tabIndex={0}>
      <table className="w-full text-[14px] leading-[24px]">
        <thead><tr>{block.head.map((h, i) => <th key={i} className="border-b border-line py-1 pr-3 text-left font-semibold"><Inlines content={h} /></th>)}</tr></thead>
        <tbody>
          {block.rows.map((r, i) => (
            <tr key={i} className="border-b border-line align-top">{r.map((c, j) => <td key={j} className="py-1 pr-3"><Inlines content={c} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `blocks` of `parseBlocks()` as elements; `skipTables` leaves the tables out (the page draws its own from the config). */
export function Markdown({ blocks, skipTables = false }: { blocks: Block[]; skipTables?: boolean }) {
  return (
    <div className="text-[14px] leading-[24px]">
      {blocks.filter((b) => !(skipTables && b.kind === "table")).map((b, i) => <BlockView key={i} block={b} />)}
    </div>
  );
}
