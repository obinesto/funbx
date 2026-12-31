import "server-only";

import { supabase } from "../supabaseConfig";
import env from "@/lib/envConfig";

const YOUTUBE_API_URL = "https://www.googleapis.com/youtube/v3";
const DEFAULT_REVALIDATE = 300;
const TRENDING_REGIONS = ["NG", "US", "GB", "IN", "BR", "DE", "AU", "JP"];
const pendingRequests = new Map();

function getApiKeys() {
  return env.server.youtubeApiKeys;
}

export function fetchYouTube(
  resourceType,
  params,
  { revalidate = DEFAULT_REVALIDATE, tags = ["youtube"] } = {},
) {
  // The Next data cache can miss concurrently. Share only active public requests
  // with the same parameters and cache policy, never errors or private state.
  const key = JSON.stringify([resourceType, params, revalidate, tags]);
  const pending = pendingRequests.get(key);
  if (pending) return pending;

  const request = requestYouTube(resourceType, params, revalidate, tags)
    .finally(() => pendingRequests.delete(key));
  pendingRequests.set(key, request);
  return request;
}

async function requestYouTube(resourceType, params, revalidate, tags) {
  const apiKeys = getApiKeys();

  if (!apiKeys.length) {
    throw new Error("No YouTube API keys are configured.");
  }

  for (const [index, apiKey] of apiKeys.entries()) {
    const searchParams = new URLSearchParams({
      ...params,
      key: apiKey,
    });

    const response = await fetch(
      `${YOUTUBE_API_URL}/${resourceType}?${searchParams.toString()}`,
      {
        signal: AbortSignal.timeout(8000),
        next: {
          revalidate,
          tags,
        },
      },
    );
    const data = await response.json();

    if (response.ok) {
      return data;
    }

    const isQuotaError =
      response.status === 403 && data?.error?.message?.includes("quota");

    if (!isQuotaError || index === apiKeys.length - 1) {
      const error = new Error(
        isQuotaError ? "YouTube API quota exceeded" : "YouTube request failed",
      );
      error.status = response.status;
      throw error;
    }
  }

  return null;
}

export async function getPopularVideos({
  maxResults = "50",
  regionCode = "US",
  revalidate = DEFAULT_REVALIDATE,
  tags = ["youtube-feed"],
} = {}) {
  const data = await fetchYouTube(
    "videos",
    {
      part: "snippet,statistics,contentDetails",
      chart: "mostPopular",
      maxResults,
      regionCode,
    },
    { revalidate, tags },
  );

  return data?.items || [];
}

export async function getHomeFeed(revalidate) {
  const initialVideos = await getPopularVideos({ revalidate });
  return { initialVideos, initialVideosAt: Date.now() };
}

export async function getTrendingVideos() {
  const results = await Promise.allSettled(
    TRENDING_REGIONS.map((regionCode) =>
      getPopularVideos({
        maxResults: "10",
        regionCode,
        revalidate: DEFAULT_REVALIDATE,
        tags: ["youtube-trending"],
      }),
    ),
  );

  const videos = results.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [],
  );

  if (!videos.length) {
    const firstError = results.find((result) => result.status === "rejected");
    throw new Error(firstError?.reason?.message || "No trending videos found.");
  }

  return [...new Map(videos.map((video) => [video.id, video])).values()].sort(
    (a, b) =>
      Number(b.statistics?.viewCount || 0) -
      Number(a.statistics?.viewCount || 0),
  );
}

async function fetchVideoDetails(videoIds) {
  const chunks = [];
  const chunkSize = 50;

  for (let index = 0; index < videoIds.length; index += chunkSize) {
    chunks.push(videoIds.slice(index, index + chunkSize));
  }

  const results = await Promise.allSettled(
    chunks.map((chunk) =>
      fetchYouTube(
        "videos",
        {
          part: "snippet,statistics,contentDetails",
          id: chunk.join(","),
        },
        {
          revalidate: 3600,
          tags: ["youtube-search"],
        },
      ),
    ),
  );

  return results.flatMap((result) =>
    result.status === "fulfilled" ? result.value?.items || [] : [],
  );
}

export async function getSearchVideos(searchQuery) {
  if (!searchQuery) {
    return [];
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  if (!normalizedQuery || normalizedQuery.length > 200) return [];

  if (supabase) {
    const { data: cachedData, error: cacheError } = await supabase
      .from("search_cache")
      .select("results, created_at")
      .eq("query", normalizedQuery)
      .single();

    if (cacheError && cacheError.code !== "PGRST116") {
      console.error("Error fetching from search cache:", cacheError);
    }

    if (cachedData?.results &&
        Date.now() - Date.parse(cachedData.created_at) < 3600000) {
      return cachedData.results;
    }
  }

  const searchResponse = await fetchYouTube(
    "search",
    {
      part: "snippet",
      q: normalizedQuery,
      type: "video",
      maxResults: "50",
      videoEmbeddable: "true",
    },
    {
      revalidate: 3600,
      tags: ["youtube-search"],
    },
  );

  const videoIds =
    searchResponse?.items?.map((item) => item.id.videoId).filter(Boolean) ||
    [];

  if (!videoIds.length) {
    return [];
  }

  const videoDetails = await fetchVideoDetails(videoIds);

  if (supabase && videoDetails.length) {
    const { error: insertError } = await supabase
      .from("search_cache")
      .upsert({
        query: normalizedQuery,
        results: videoDetails,
        created_at: new Date().toISOString(),
      }, { onConflict: "query" });

    if (insertError) {
      console.error("Error saving search cache:", insertError);
    }
  }

  return videoDetails;
}
