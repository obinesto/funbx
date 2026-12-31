import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { create } from "zustand";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

function loadFeed(dependencies) {
  const source = readFileSync("hooks/useQueries.js", "utf8")
    .split("export const useSearchVideos")[0]
    .replace(/^import[\s\S]*?from "[^"]+";/gm, "")
    .replace("export const useFeed", "const useFeed");
  return vm.runInNewContext(source + "\nuseFeed", {
    authStore: () => ({ isAuthenticated: false }),
    useQuery: (options) => options,
    ...dependencies,
  });
}

test("home reuses a fresh snapshot and fetches new videos when it becomes stale", async () => {
  const snapshot = [{ id: "initial" }];
  const refreshed = [{ id: "refreshed" }];
  const initialVideosAt = Date.now();
  let requests = 0;
  const client = new QueryClient();
  const useFeed = loadFeed({
    useQueryClient: () => client,
    fetchGuestFeed: async () => {
      requests++;
      return refreshed;
    },
  });
  const options = useFeed({ initialVideos: snapshot, initialVideosAt });
  const observer = new QueryObserver(client, options);
  const unsubscribe = observer.subscribe(() => {});
  try {
    assert.deepEqual(observer.getCurrentResult().data, snapshot);
    assert.equal(requests, 0);
    assert.equal(options.gcTime, 300000);
    client.setQueryData(options.queryKey, snapshot, { updatedAt: initialVideosAt - 300001 });
    assert.equal(observer.getCurrentResult().isStale, true);
    const result = await observer.refetch();
    assert.deepEqual(result.data, refreshed);
    assert.equal(requests, 1);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("signed-in feed uses recent unique interactions and samples the full recommendation pool", async () => {
  const client = new QueryClient();
  const ids = Array.from({ length: 11 }, (_, i) => String(i).padStart(11, "0"));
  const interactions = ids.map((video_id, i) => ({
    video_id,
    created_at: new Date(2026, 0, 12 - i).toISOString(),
  }));
  const searches = [];
  const popular = [{ id: "popular" }];
  let pool;
  const useFeed = loadFeed({
    useQueryClient: () => client,
    authStore: () => ({ isAuthenticated: true, token: "fixture", user: { email: "a@example.test" } }),
    fetchWithAuth: async (url) => Response.json(url.startsWith("/api/history")
      ? { watchHistory: interactions.slice(1) }
      : { likes: interactions.slice(0, 2) }),
    fetchGuestFeed: async () => popular,
    Sentry: { addBreadcrumb() {} },
    axios: {
      async get(url, { params }) {
        if (url === "/api/youtube/videos") {
          assert.equal(params.id, ids.slice(0, 10).join(","));
          return { data: { items: ids.slice(0, 10).map((title) => ({ snippet: { title } })) } };
        }
        searches.push(params);
        return { data: { items: Array.from({ length: 50 }, (_, i) => ({
          id: { videoId: params.q + i },
        })) } };
      },
    },
    shuffleArray: (items) => {
      pool = items;
      return [items[0], ...items.slice(1).reverse()];
    },
    fetchYouTubeVideosByIds: async (selected) => selected.map((id) => ({ id })),
  });
  const feed = await useFeed({ initialVideos: [{ id: "static" }], initialVideosAt: Date.now() }).queryFn();
  assert.equal(searches.length, 10);
  assert.ok(searches.every((search) => search.maxResults === 50));
  assert.equal(pool.length, 501);
  assert.equal(feed.length, 50);
  assert.equal(feed[0].id, "popular");
  assert.equal(feed[1].id, ids[9] + "49");
  client.clear();
});

test("worker upgrades discard private data and preserve the offline shell", async () => {
  const handlers = {};
  const data = new Map([
    ["unrelated", new Map()],
    ["funbx-rsc-v1", new Map()],
    ["funbx-runtime-v1", new Map()],
  ]);
  const requests = [];
  const key = (request) => new URL(request.url || request, "https://test.invalid").href;
  const caches = {
    keys: async () => [...data.keys()],
    delete: async (name) => data.delete(name),
    async open(name) {
      if (!data.has(name)) data.set(name, new Map());
      const entries = data.get(name);
      return {
        addAll: async (urls) => urls.forEach((url) => entries.set(key(url), new Response("offline"))),
        put: async (request, response) => entries.set(key(request), response),
        match: async (request) => entries.get(key(request)),
      };
    },
  };
  let offline = false;
  const self = {
    location: { origin: "https://test.invalid" },
    addEventListener: (name, handler) => { handlers[name] = handler; },
    skipWaiting() {},
    clients: { claim() {} },
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self, caches, URL, Response,
    async fetch(request) {
      requests.push(request.url);
      if (offline) throw Error("offline");
      return new Response("private");
    },
  });

  async function dispatch(name, request) {
    const tasks = [];
    let result;
    handlers[name]({
      request,
      waitUntil: (task) => tasks.push(task),
      respondWith: (response) => { result = response; },
    });
    const response = await result;
    await Promise.all(tasks);
    return response;
  }

  await dispatch("install");
  await dispatch("activate");
  assert.deepEqual(requests, []);
  assert.ok(data.has("unrelated"));
  assert.ok(!data.has("funbx-rsc-v1") && !data.has("funbx-runtime-v1"));
  const navigation = { url: key("/history"), mode: "navigate", method: "GET", headers: new Headers() };
  const rsc = { ...navigation, mode: "cors", headers: new Headers({ RSC: "1" }) };
  await dispatch("fetch", navigation);
  await dispatch("fetch", rsc);
  assert.equal(await dispatch("fetch", { ...navigation, mode: "cors", url: key("/api/likes") }), undefined);
  assert.ok([...data.values()].every((entries) => !entries.has(navigation.url)));
  offline = true;
  assert.equal(await (await dispatch("fetch", navigation)).text(), "offline");
  assert.equal((await dispatch("fetch", rsc)).status, 503);
});

test("proxy rejects unbounded requests before spending quota", async () => {
  const calls = [];
  const source = readFileSync("app/api/youtube/[resourceType]/route.js", "utf8")
    .replace(/^import .*;$/gm, "").replace("export async function GET", "async function GET");
  const get = vm.runInNewContext(source + "\nGET", {
    URL, NextResponse: Response,
    fetchYouTube: async (resource, params) => { calls.push([resource, params]); return { items: [] }; },
  });
  const request = (resourceType, query) => get(
    new Request("https://test.invalid/api/youtube/" + resourceType + "?" + query),
    { params: Promise.resolve({ resourceType }) },
  );
  for (const [resource, query] of [
    ["unknown", "part=snippet"],
    ["videos", "part=snippet&id=invalid"],
    ["videos", "part=snippet&id=" + Array(51).fill("abcdefghijk").join(",")],
    ["search", "q=demo&maxResults=51"],
    ["search", "q=" + "x".repeat(201)],
  ]) assert.equal((await request(resource, query)).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await request("videos", "part=snippet&id=abcdefghijk,abcdefghijk")).status, 200);
  assert.equal(calls[0][1].id, "abcdefghijk");
  assert.equal((await request("search", "q=demo&maxResults=10&key=ignored")).status, 200);
  assert.equal(calls[1][1].key, undefined);
  const chart = new Request("https://test.invalid/api/youtube/videos?part=snippet&chart=mostPopular", {
    headers: { "x-vercel-ip-country": "NG" },
  });
  await get(chart, { params: Promise.resolve({ resourceType: "videos" }) });
  assert.equal(calls[2][1].regionCode, "NG");
});

test("session status checks the server cookie without exposing credentials", async () => {
  let user = { uid: "a", email: "a@example.test" };
  const source = readFileSync("app/api/session/route.js", "utf8")
    .replace(/^import .*;$/gm, "")
    .replaceAll("export async function", "async function");
  const get = vm.runInNewContext(source + "\nGET", {
    NextResponse: Response,
    getCurrentUser: async () => user,
  });
  const accepted = await get();
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { uid: "a" });
  assert.equal(accepted.headers.get("cache-control"), "private, no-store");
  user = null;
  const rejected = await get();
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers.get("cache-control"), "private, no-store");
});

test("login and logout write once and concurrent actions reuse the session", async () => {
  let listener;
  const auth = { currentUser: null };
  const user = { email: "a@example.test", getIdToken: async () => "a" };
  const calls = [];
  const source = readFileSync("store/authStore.js", "utf8")
    .replace(/^import[\s\S]*?from "[^"]+";/gm, "")
    .replace("export default authStore;", "authStore");
  const store = vm.runInNewContext(source, {
    auth, create, console,
    GoogleAuthProvider: class {},
    onIdTokenChanged: (_, callback) => { listener = callback; },
    async signOut() {
      auth.currentUser = null;
      await listener(null);
    },
    async signInWithEmailAndPassword() {
      auth.currentUser = user;
      await listener(user);
      return { user };
    },
    findUserByEmail: async () => ({ firebase_uid: "a" }),
    async fetch(url, options) {
      assert.equal(url, "/api/session");
      calls.push(options.method);
      return Response.json({ expiresAt: Date.now() + 5 * 86400000 });
    },
  });
  await listener(null);
  assert.deepEqual(calls, []);
  await store.getState().loginWithEmail(user.email, "fixture");
  assert.deepEqual(calls.splice(0), ["POST"]);
  await Promise.all([store.getState().refreshSession(), store.getState().refreshSession()]);
  assert.deepEqual(calls, []);
  user.getIdToken = async () => "b";
  await Promise.all([listener(user), store.getState().refreshSession()]);
  assert.deepEqual(calls.splice(0), ["POST"]);
  await store.getState().logout();
  assert.deepEqual(calls, ["DELETE"]);
  assert.equal(store.getState().token, null);
});
