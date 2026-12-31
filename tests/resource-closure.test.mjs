import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { create } from "zustand";
import { QueryClient } from "@tanstack/react-query";

const read = (path) => readFileSync(path, "utf8")
  .replace(/^import[\s\S]*?from "[^"]+";/gm, "");

test("production sampling keeps error capture and skips initialization metrics", () => {
  for (const file of ["instrumentation-client.js", "sentry.server.config.js", "sentry.edge.config.js"]) {
    let options;
    const Sentry = {
      init: (value) => { options = value; },
      replayIntegration: () => ({}),
    };
    vm.runInNewContext(read(file).replace("export const", "const"), {
      Sentry, process: { env: { NODE_ENV: "production" } },
    });
    assert.equal(options.tracesSampleRate, 0.1);
    assert.equal(options.sampleRate, undefined);
    assert.equal(options.enabled, undefined);
    if (file === "instrumentation-client.js") {
      assert.equal(options.replaysSessionSampleRate, 0.01);
      assert.equal(options.replaysOnErrorSampleRate, 0.25);
    }
  }
});

test("concurrent public requests share a lookup and failures do not poison later attempts", async () => {
  const source = read("lib/server/youtube.js")
    .split("export async function getPopularVideos")[0]
    .replace("export function fetchYouTube", "function fetchYouTube");
  let calls = 0;
  const fetchYouTube = vm.runInNewContext(source + "\nfetchYouTube", {
    URLSearchParams, AbortSignal,
    env: { server: { youtubeApiKeys: ["fixture"] } },
    async fetch() {
      calls++;
      return calls === 1 ? Response.json({}, { status: 503 }) : Response.json({ items: [] });
    },
  });
  const lookup = () => fetchYouTube("search", { q: "demo" });
  const failed = await Promise.allSettled([lookup(), lookup()]);
  assert.ok(failed.every((result) => result.status === "rejected"));
  assert.equal(calls, 1);
  await Promise.all([lookup(), lookup(), fetchYouTube("search", { q: "other" })]);
  assert.equal(calls, 3);
});

test("server session validity controls reuse even if the Firebase token is unchanged", async () => {
  let now = Date.now();
  let listener;
  const user = { email: "a@example.test", getIdToken: async () => "fixture" };
  const auth = { currentUser: user };
  const document = { cookie: "funbx_session=1" };
  const writes = [];
  const source = read("store/authStore.js").replace("export default authStore;", "authStore");
  const store = vm.runInNewContext(source, {
    auth, create, console, document, Date: { now: () => now },
    GoogleAuthProvider: class {},
    onIdTokenChanged: (_, callback) => { listener = callback; },
    async fetch(url, options) {
      assert.equal(url, "/api/session");
      writes.push(options.method);
      document.cookie = "funbx_session=1";
      return Response.json({ expiresAt: now + 5 * 86400000 });
    },
  });
  await listener(user);
  now += 5 * 86400000 - 300001;
  await store.getState().refreshSession();
  assert.deepEqual(writes, ["POST"]);
  now += 1;
  await Promise.all([store.getState().refreshSession(), store.getState().refreshSession()]);
  assert.deepEqual(writes, ["POST", "POST"]);
  now += 5 * 86400000 + 1;
  await store.getState().refreshSession();
  assert.equal(writes.length, 3);
  document.cookie = "";
  await store.getState().refreshSession();
  assert.equal(writes.length, 4);
});

test("recommendation searches share public results across concurrent feeds and expire after one hour", async () => {
  const client = new QueryClient();
  const user = { email: "one@example.test" };
  const searches = [];
  const source = read("hooks/useQueries.js").split("export const useSearchVideos")[0]
    .replace("export const useFeed", "const useFeed");
  const useFeed = vm.runInNewContext(source + "\nuseFeed", {
    authStore: () => ({ user: { ...user }, token: "fixture", isAuthenticated: true }),
    useQuery: (options) => options,
    useQueryClient: () => client,
    Sentry: { addBreadcrumb() {} },
    fetchWithAuth: async (url) => Response.json(url.startsWith("/api/history")
      ? { watchHistory: [{ video_id: "abcdefghijk", created_at: "2026-01-01" }] }
      : { likes: [] }),
    axios: {
      async get(url, { params }) {
        if (url.endsWith("/videos")) return { data: { items: [{ snippet: { title: "demo", categoryId: "10" } }] } };
        searches.push(params.q);
        return { data: { items: [{ id: { videoId: "12345678901" } }] } };
      },
    },
    fetchGuestFeed: async () => [{ id: "popular" }],
    fetchYouTubeVideosByIds: async (ids) => ids.map((id) => ({ id })),
    shuffleArray: (items) => items,
  });
  try {
    const first = useFeed();
    user.email = "two@example.test";
    const second = useFeed();
    assert.notEqual(first.queryKey[1], second.queryKey[1]);
    const feeds = await Promise.all([first.queryFn(), second.queryFn()]);
    assert.equal(feeds[0].length, 2);
    assert.equal(feeds[1].length, 2);
    await second.queryFn();
    assert.deepEqual(searches, ["demo"]);
    const key = ["feed-search", "demo", "10"];
    client.setQueryData(key, client.getQueryData(key), { updatedAt: Date.now() - 3600001 });
    await first.queryFn();
    assert.deepEqual(searches, ["demo", "demo"]);
  } finally {
    client.clear();
  }
});
