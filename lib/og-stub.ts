// STUB (foundation): lane tools replaces the two routes that use this, and this file with them. A 1 x 1 pixel PNG, a valid static
// response for `/og/findings/[id]` and `/og/brief/[date]` until the tools lane draws the 1200 x 630 share previews of SPEC §7 with
// `next/og`. Not a share preview: it holds no text and no design. New for this project.

/** The bytes of a 1 x 1 pixel PNG (the signature, IHDR, one IDAT and IEND). */
export const PLACEHOLDER_PNG: Uint8Array = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

/** A response of the placeholder: `image/png`, cached for a year as the final previews will be (they are built once). */
export function placeholderResponse(): Response {
  return new Response(PLACEHOLDER_PNG as BodyInit, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" } });
}
