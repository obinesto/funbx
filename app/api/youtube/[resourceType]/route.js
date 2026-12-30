import { NextResponse } from "next/server";
import { fetchYouTube } from "@/lib/server/youtube";

const videoId = /^[A-Za-z0-9_-]{11}$/;
const searchOptions = {
  order: ["date"],
  relevanceLanguage: ["en"],
  safeSearch: ["moderate"],
  videoEmbeddable: ["true"],
  videoSyndicated: ["true"],
};

function videoParams(query, country) {
  const part = query.get("part");
  if (!["snippet", "snippet,statistics,contentDetails"].includes(part)) return;
  if (query.has("id")) {
    const ids = query.get("id").split(",");
    if (ids.length > 50 || !ids.every((id) => videoId.test(id))) return;
    return { part, id: [...new Set(ids)].join(",") };
  }
  const regionCode = (query.get("regionCode") || country || "US").toUpperCase();
  if (query.get("chart") !== "mostPopular" || !/^[A-Z]{2}$/.test(regionCode)) return;
  return { part, chart: "mostPopular", regionCode, maxResults: 50 };
}

function searchParams(query) {
  const q = query.get("q")?.trim();
  const maxResults = Number(query.get("maxResults") || 10);
  if (!q || q.length > 200 || !Number.isInteger(maxResults) ||
      maxResults < 1 || maxResults > 50) return;
  const params = { part: "snippet", type: "video", q, maxResults };
  for (const [key, values] of Object.entries(searchOptions)) {
    if (!query.has(key)) continue;
    const value = query.get(key);
    if (!values.includes(value)) return;
    params[key] = value;
  }
  const category = query.get("videoCategoryId");
  if (category && category !== "undefined") {
    if (!/^\d{1,3}$/.test(category)) return;
    params.videoCategoryId = category;
  }
  return params;
}

export async function GET(request, { params }) {
  const { resourceType } = await params;
  const url = new URL(request.url);
  const query = url.searchParams;
  const options = resourceType === "videos"
    ? videoParams(query, request.headers.get("x-vercel-ip-country"))
    : resourceType === "search" ? searchParams(query) : null;
  if (!options || url.search.length > 2048) {
    return NextResponse.json({ message: "Invalid YouTube request" }, { status: 400 });
  }

  try {
    const data = await fetchYouTube(resourceType, options, {
      revalidate: resourceType === "search" ? 3600 : 300,
      tags: ["youtube-public"],
    });
    return NextResponse.json(data);
  } catch (error) {
    const status = error.status || (error.name === "TimeoutError" ? 504 : 502);
    return NextResponse.json({
      message: error.message === "YouTube API quota exceeded"
        ? error.message : "Unable to load YouTube results",
    }, { status });
  }
}
