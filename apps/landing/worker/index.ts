import { SITE_ORIGIN } from "../src/indexability";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const siteHost = new URL(SITE_ORIGIN).hostname;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const www = url.hostname === `www.${siteHost}`;
    const ours =
      url.hostname === siteHost || url.hostname.endsWith(`.${siteHost}`);
    if (www || (ours && url.protocol === "http:")) {
      url.port = "";
      url.protocol = "https:";
      if (www) url.hostname = siteHost;
      return Response.redirect(url.href, 301);
    }

    const response = await env.ASSETS.fetch(request);
    if (url.hostname === siteHost) return response;
    // Development, workers.dev and preview copies must never be indexed.
    const copy = new Response(response.body, response);
    copy.headers.set("X-Robots-Tag", "noindex, nofollow");
    return copy;
  },
};
