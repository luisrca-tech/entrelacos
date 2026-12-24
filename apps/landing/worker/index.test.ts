import { describe, expect, it, vi } from "vitest";
import worker from "./index";

const call = async (url: string, asset = new Response("page")) => {
  const fetch = vi.fn(async (_request: Request) => asset);
  const request = new Request(url);
  const response = await worker.fetch(request, { ASSETS: { fetch } });
  return { fetch, request, response };
};

describe("landing Worker redirects", () => {
  it.each([
    ["http://entrelacosbr.site/", "https://entrelacosbr.site/"],
    [
      "http://entrelacosbr.site/duvidas?utm_source=ig&a=%20b",
      "https://entrelacosbr.site/duvidas?utm_source=ig&a=%20b",
    ],
    [
      "https://www.entrelacosbr.site/duvidas?x=1",
      "https://entrelacosbr.site/duvidas?x=1",
    ],
    [
      "http://www.entrelacosbr.site/privacidade?x=1",
      "https://entrelacosbr.site/privacidade?x=1",
    ],
    ["http://entrelacosbr.site:8080/a", "https://entrelacosbr.site/a"],
    ["http://dev.entrelacosbr.site/a", "https://dev.entrelacosbr.site/a"],
    [
      "http://entrelacosbr.site//evil.example/a",
      "https://entrelacosbr.site//evil.example/a",
    ],
  ])("sends %s to %s in one hop", async (from, to) => {
    const { fetch, response } = await call(from);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(to);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    "http://localhost:8787/duvidas",
    "http://127.0.0.1:8787/",
    "http://notentrelacosbr.site/",
    "http://entrelacosbr.site.example.com/",
  ])("does not redirect %s", async (url) => {
    const { response } = await call(url);
    expect(response.status).toBe(200);
  });
});

describe("landing Worker assets", () => {
  it("returns the production asset response untouched", async () => {
    const asset = new Response("page", { headers: { etag: '"a"' } });
    const { fetch, request, response } = await call(
      "https://entrelacosbr.site/duvidas",
      asset,
    );
    expect(fetch).toHaveBeenCalledExactlyOnceWith(request);
    expect(response).toBe(asset);
    expect(response.headers.has("x-robots-tag")).toBe(false);
  });

  it.each([
    "https://dev.entrelacosbr.site/",
    "https://entrelacos.entrelacos.workers.dev/",
    "https://feat-x-entrelacos.entrelacos.workers.dev/duvidas",
    "http://localhost:8787/",
  ])("marks %s as noindex and keeps the asset", async (url) => {
    const { response } = await call(
      url,
      new Response("page", { headers: { etag: '"a"' } }),
    );
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("etag")).toBe('"a"');
    expect(await response.text()).toBe("page");
  });

  it.each([304, 404])("keeps status %s outside production", async (status) => {
    const { response } = await call(
      "https://dev.entrelacosbr.site/x",
      new Response(null, { status }),
    );
    expect(response.status).toBe(status);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});
