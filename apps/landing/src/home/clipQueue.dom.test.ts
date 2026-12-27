// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClipQueue } from "./clipQueue";

type Request = {
  clip: string;
  signal: AbortSignal;
  answer(ok?: boolean): Promise<void>;
};
let requests: Request[];
let readyState: DocumentReadyState;

beforeEach(() => {
  requests = [];
  readyState = "complete";
  vi.spyOn(document, "readyState", "get").mockImplementation(() => readyState);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue();
  URL.createObjectURL = vi.fn(() => "blob:clip");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (clip: string, { signal }: { signal: AbortSignal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
          requests.push({
            clip,
            signal,
            async answer(ok = true) {
              resolve({ ok, blob: async () => new Blob() });
              await vi.waitFor(() => {});
              await new Promise((done) => setTimeout(done));
            },
          });
        }),
    ),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const video = (clip: string) => {
  const element = document.createElement("video");
  element.dataset.src = clip;
  element.dataset.shot = clip;
  return element;
};
const asked = () => requests.map(({ clip }) => clip);

describe("createClipQueue", () => {
  it("loads one clip at a time, in the order they are wanted", async () => {
    const queue = createClipQueue(window);
    const [now, next] = [video("now"), video("next")];
    queue.want([now, next]);
    expect(asked()).toEqual(["now"]);
    await requests[0].answer();
    expect(now.src).toBe("blob:clip");
    expect(asked()).toEqual(["now", "next"]);
  });

  it("leaves the line to the page until it has loaded", async () => {
    readyState = "interactive";
    const queue = createClipQueue(window);
    queue.want([video("now"), video("next")]);
    await requests[0].answer();
    expect(asked()).toEqual(["now"]);
    readyState = "complete";
    window.dispatchEvent(new Event("load"));
    expect(asked()).toEqual(["now", "next"]);
  });

  it("never asks twice for a clip it is loading or has", async () => {
    const queue = createClipQueue(window);
    const now = video("now");
    queue.want([now]);
    queue.want([now]);
    await requests[0].answer();
    queue.want([now]);
    expect(asked()).toEqual(["now"]);
  });

  it("drops what is on its way when the reader jumps elsewhere", async () => {
    const queue = createClipQueue(window);
    const [now, next, far] = [video("now"), video("next"), video("far")];
    queue.want([now, next]);
    queue.want([far, next]);
    expect(requests[0].signal.aborted).toBe(true);
    expect(asked()).toEqual(["now", "far"]);
    await requests[1].answer();
    expect(now.getAttribute("src")).toBeNull();
    queue.want([now]);
    expect(asked()).toEqual(["now", "far", "next", "now"]);
  });

  it("keeps a clip on its way when its own turn comes", async () => {
    const queue = createClipQueue(window);
    const [now, next, later] = [video("now"), video("next"), video("later")];
    queue.want([now, next]);
    await requests[0].answer();
    queue.want([next, later]);
    expect(requests[1].signal.aborted).toBe(false);
    expect(asked()).toEqual(["now", "next"]);
  });

  it("lets a phone beside the pinned one play while its clip arrives", async () => {
    const queue = createClipQueue(window);
    const beside = video("beside");
    delete beside.dataset.shot;
    queue.want([beside, video("next")]);
    expect(beside.getAttribute("src")).toBe("beside");
    await new Promise((done) => setTimeout(done));
    expect(asked()).toEqual([]);
    beside.dispatchEvent(new Event("suspend"));
    await new Promise((done) => setTimeout(done));
    expect(asked()).toEqual(["next"]);
  });

  it("stops when nothing is wanted", () => {
    const queue = createClipQueue(window);
    queue.want([video("now")]);
    queue.want([]);
    expect(requests[0].signal.aborted).toBe(true);
  });

  it("hands a clip that cannot be held to the browser and goes on", async () => {
    const queue = createClipQueue(window);
    const now = video("now");
    queue.want([now, video("next")]);
    await requests[0].answer(false);
    expect(now.getAttribute("src")).toBe("now");
    expect(asked()).toEqual(["now", "next"]);
  });
});
