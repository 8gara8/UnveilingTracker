// Next.js configuration (SPEC §6, §7 "Security headers", §9.1). Every page is generated at build time from the JSON files of the
// content folder (`UT_CONTENT_DIR`, else `content/`); nothing runs per request, so no route handler or middleware reads a request.
//
// The content security policy and the five headers every route gets are Cyber's, with one change (SPEC §7): `img-src` is
// `'self' data:` and the https hosts of `config/source-tiers.json` `figure_hosts`, which are the hosts a finding's figure may come
// from (FIGURE_LICENCE, §4.12), read once when this file loads. Inline script and style are allowed, since nonces need per-request
// rendering; the plain-text rules of §7 are the defence. `'unsafe-eval'` only outside production, for the dev server's React tooling.
//
// Cyber's next.config.ts at the fork commit 3ced1fb, adapted: the figure hosts in `img-src` and the exported helpers' arguments, so a test
// can give them (`contentSecurityPolicy(env, hosts)`); the `globalNotFound` flag is new (one root layout inside a route group).
import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/** A bare host name: letters, digits and hyphens in dot-separated labels, at least two labels. Nothing that could end or add a CSP source. */
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The hosts of `config/source-tiers.json` `figure_hosts` (SPEC §4.11), as given. Throws when the file or the list is missing, or when an
 * entry is no bare host name (a scheme, a path, a port, a wildcard, white space or a CSP keyword would change what the policy allows).
 * `root` is the repository root; Next runs from it.
 */
export function figureHosts(root: string = process.cwd()): string[] {
  const file = path.join(root, "config", "source-tiers.json");
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  const hosts = (parsed as { figure_hosts?: unknown } | null)?.figure_hosts;
  if (!Array.isArray(hosts)) throw new Error(`${file} has no figure_hosts list`);
  return hosts.map((host) => {
    if (typeof host !== "string" || !HOST.test(host)) throw new Error(`figure_hosts holds a value that is no bare host name: ${JSON.stringify(host)}`);
    return host;
  });
}

/** The figure hosts, read once when this file loads (the build and the dev server read the config once). */
const FIGURE_HOSTS: readonly string[] = figureHosts();

/** The Content-Security-Policy value for this NODE_ENV and these figure hosts (§7): `img-src 'self' data:` then each host as `https://<host>`. */
export function contentSecurityPolicy(env: string | undefined = process.env.NODE_ENV, hosts: readonly string[] = FIGURE_HOSTS): string {
  const script = env === "production" ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  const images = ["'self'", "data:", ...hosts.map((host) => `https://${host}`)].join(" ");
  return [
    "default-src 'self'",
    script,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${images}`,
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/** The five headers every route gets (§7), in this order. */
export function securityHeaders(
  env: string | undefined = process.env.NODE_ENV,
  hosts: readonly string[] = FIGURE_HOSTS,
): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(env, hosts) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  ];
}

/** The rewrite's `source`: any address with a `%` in it (path-to-regexp, as Next.js reads a rewrite's source). */
export const MALFORMED_ESCAPE_SOURCE = "/:path(.*%.*)";
/** The rewrite's `destination`: an address that is no route of the site, so that it is answered with the site's 404. */
export const NO_SUCH_PAGE = "/no-such-page";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The site's only root layout is inside the `(en)` route group, so an unmatched URL has no layout to draw its 404 in: Next.js 16
  // would answer with its own bare page. `app/global-not-found.tsx` draws it instead (SPEC §6 "The 404"), and Next.js documents the
  // file as experimental behind this flag.
  experimental: { globalNotFound: true },
  // The site draws no `next/image` (a figure is a plain `<img>`, §7), so the built-in image optimizer, `/_next/image`, would be an unused
  // endpoint that resizes any local PNG per request. `unoptimized` leaves it out: the address answers the site's own 404.
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
  // An address with a malformed escape in a dynamic segment (`/findings/%zz`, `/brief/%FF`) makes the router of Next.js 16.5.0 throw while it
  // decodes the segment, before any page runs, and answer `500 Internal Server Error` in plain text with none of the five headers. No
  // page, `notFound()` or `dynamicParams = false` can change that, and middleware is out (§6). An address that holds a `%` names no page of
  // this site (ids, dates and facet values are ASCII, and no link carries an escape), so a rule of the config answers it with the 404 the
  // other unmatched addresses get: it runs after the files (so no built asset is touched) and before the dynamic routes (where the throw is),
  // and its destination is no route of the site. A valid escape (`/findings/%61`) is a 404 too.
  async rewrites() {
    return { beforeFiles: [], afterFiles: [{ source: MALFORMED_ESCAPE_SOURCE, destination: NO_SUCH_PAGE }], fallback: [] };
  },
};

export default nextConfig;
