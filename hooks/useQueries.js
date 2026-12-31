import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import authStore from "@/store/authStore";
import { fetchWithAuth, ensureServerSession } from "@/lib/client/authRequests";
import * as Sentry from "@sentry/react";
import { handleApiError, shuffleArray } from "@/utils/queryHelpers";
import {
  fetchGuestFeed,
  fetchYouTubeVideosByIds,
} from "@/lib/client/videoRequests";
import {
  deleteVideoAction,
  setSavedVideoAction,
  setSubscriptionAction,
  setVideoLikeAction,
} from "@/lib/server/protectedActions";

const STALE_TIME = 1000 * 60 * 5; // 5 minutes
const CACHE_TIME = 1000 * 60 * 60 * 24 * 7; // 1 week

export const useFeed = ({ initialVideos = [], initialVideosAt } = {}) => {
  const { isAuthenticated, token, user } = authStore();
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ["feed", isAuthenticated ? user?.email : null],
    enabled: !isAuthenticated || Boolean(user?.email && token),
    initialData: !isAuthenticated && initialVideos.length ? initialVideos : undefined,
    initialDataUpdatedAt: initialVideosAt,
    queryFn: async () => {
      try {
        if (isAuthenticated && user?.email && token) {
          // Fetch user's watch history and likes
          const [historyResponse, likesResponse] = await Promise.all([
            fetchWithAuth(
              `/api/history?email=${encodeURIComponent(user.email)}`, {}, user.email,
            ).catch(() => null),
            fetchWithAuth(
              `/api/likes?email=${encodeURIComponent(user.email)}`, {}, user.email,
            ).catch(() => null),
          ]);

          const historyData = historyResponse?.ok
            ? await historyResponse.json()
            : null;
          const likesData = likesResponse?.ok
            ? await likesResponse.json()
            : null;

          // Combine, sort and get seed videoIds whose titles are going to be passed as query to search endpoint
          const combinedInteractions = [
            ...(historyData?.watchHistory || []),
            ...(likesData?.likes || []),
          ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

          // A video can appear in both history and likes.
          if (combinedInteractions.length) {
            const ids = combinedInteractions
              .map((item) => item.video_id)
              .filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
            const newSeedVideoIds = [...new Set(ids)].slice(0, 10).join(",");
            if (!newSeedVideoIds) return fetchGuestFeed();
            const { data: videos } = await axios.get("/api/youtube/videos", {
              params: {
                part: "snippet",
                id: newSeedVideoIds,
              },
            });

            // Get video titles to use as search seeds
            const seedVideos = videos.items || [];

            if (seedVideos.length) {
              Sentry.addBreadcrumb({
                category: "feed",
                message:
                  "Fetching personalized feed based on recent interactions",
                level: "info",
              });

              // Titles in different categories represent different searches.
              const seeds = new Map(
                seedVideos.map((video) => [
                  JSON.stringify([video.snippet.title, video.snippet.categoryId]),
                  video,
                ]),
              );
              const searchPromises = [...seeds.values()].map((video) =>
                queryClient.fetchQuery({
                  // Only public search results are shared. The feed itself is account-scoped.
                  queryKey: ["feed-search", video.snippet.title, video.snippet.categoryId],
                  staleTime: 3600000,
                  gcTime: 3600000,
                  retry: false,
                  queryFn: async ({ signal }) => {
                    const { data } = await axios.get("/api/youtube/search", {
                      signal,
                      params: {
                        part: "snippet",
                        type: "video",
                        q: video.snippet.title,
                        maxResults: 50,
                        order: "date",
                        videoCategoryId: video.snippet.categoryId,
                        relevanceLanguage: "en",
                        safeSearch: "moderate",
                        videoEmbeddable: true,
                      },
                    });
                    return (data.items || []).map((item) => item.id.videoId).filter(Boolean);
                  },
                }).catch(() => []),
              );

              const searchResults = await Promise.all(searchPromises);

              // Combine all results and remove duplicates
              const uniqueVideoIds = [...new Set(searchResults.flat())];

              if (uniqueVideoIds.length > 0) {
                Sentry.addBreadcrumb({
                  category: "videos",
                  message: "Fetching detailed video information",
                  level: "info",
                });

                // Sample the full pool before requesting details. The popular
                // videos already have metadata, and only 50 cards are displayed.
                const popular = await fetchGuestFeed();
                const byId = new Map(popular.map((video) => [video.id, video]));
                const pool = [...new Set([...byId.keys(), ...uniqueVideoIds])];
                const selected = shuffleArray(pool).slice(0, 50);
                const missing = selected.filter((id) => !byId.has(id));
                const details = await fetchYouTubeVideosByIds(missing);
                for (const video of details) byId.set(video.id, video);
                const feed = selected.map((id) => byId.get(id)).filter(Boolean);
                return feed.length ? feed : popular;
              }
            }
          }
        }
        // Guest user logic (or fallback for authenticated users)
        return await fetchGuestFeed();
      } catch (error) {
        handleApiError(error);
      }
    },
    staleTime: STALE_TIME,
    gcTime: STALE_TIME,
    refetchOnWindowFocus: true,
    retry: false,
  });
};

export const useSearchVideos = (query) => {
  return useQuery({
    queryKey: ["search", query.trim().toLowerCase()],
    queryFn: async ({ signal }) => {
      if (!query) return [];
      try {
        Sentry.addBreadcrumb({
          category: "search",
          message: "Searching for videos",
          level: "info",
        });
        const { data } = await axios.get("/api/search", {
          signal,
          params: {
            q: query,
          },
        });
        return data;
      } catch (error) {
        if (signal.aborted) throw error;
        handleApiError(error);
      }
    },
    enabled: Boolean(query.trim() && query.length <= 200),
    staleTime: 1000 * 60 * 60, // 1 hour
    gcTime: CACHE_TIME,
    refetchOnWindowFocus: false,
    retry: false,
  });
};

export const useVideoDetails = (videoId, options = {}) => {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ["video", videoId],
    queryFn: async () => {
      if (!videoId) throw new Error("Video ID is required");

      try {
        Sentry.addBreadcrumb({
          category: "video",
          message: "Fetching video details",
          level: "info",
        });
        const response = await axios.get("/api/youtube/videos", {
          params: {
            part: "snippet,statistics,contentDetails",
            id: videoId,
          },
        });

        if (!response.data?.items?.length) {
          throw new Error("Video not found");
        }

        const items = response.data.items;
        // Cache individual video data for future use
        if (videoId.includes(",")) {
          items.forEach((item) => {
            queryClient.setQueryData(["video", item.id], item);
          });
          return items;
        }

        return items[0];
      } catch (error) {
        handleApiError(error);
      }
    },
    enabled: Boolean(videoId && options.enabled !== false),
    staleTime: STALE_TIME,
    gcTime: CACHE_TIME,
    retry: false,
  });
};

export const useRelatedVideos = (videoId, videoTitle) => {
  return useQuery({
    queryKey: ["relatedVideos", videoId, videoTitle],
    queryFn: async () => {
      if (!videoTitle) {
        throw new Error("Video title is required to fetch related videos");
      }

      try {
        Sentry.addBreadcrumb({
          category: "related-videos",
          message: "Fetching related videos",
          level: "info",
        });
        const response = await axios.get("/api/youtube/search", {
          params: {
            part: "snippet",
            type: "video",
            safeSearch: "moderate",
            videoEmbeddable: true,
            videoSyndicated: true,
            maxResults: 10,
            q: videoTitle.slice(0, 200),
          },
        });

        if (!response.data?.items?.length) {
          throw new Error("No related videos found");
        }

        return response.data.items.filter(
          (item) => item.id.videoId !== videoId,
        );
      } catch (error) {
        handleApiError(error);
      }
    },
    enabled: Boolean(videoId && videoTitle),
    staleTime: STALE_TIME,
    gcTime: CACHE_TIME,
    refetchOnWindowFocus: false,
    retry: false,
  });
};

export const useAddToHistory = () => {
  const queryClient = useQueryClient();
  const { user } = authStore();

  return useMutation({
    mutationFn: async ({ videoId }) => {
      try {
        Sentry.addBreadcrumb({
          category: "history",
          message: "Adding to watch history",
          level: "info",
        });
        const response = await fetchWithAuth(`/api/history`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            videoId,
            email: user.email,
            action: "add",
          }),
        }, user.email);
        if (!response.ok) throw new Error("Failed to add to history");
        return response.json();
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["watchHistory"] });
    },
  });
};

export const useVideoLikeMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ videoId, action, email }) => {
      try {
        Sentry.addBreadcrumb({
          category: "likes",
          message: `${action} video like`,
          level: "info",
        });

        await ensureServerSession(email);
        return await setVideoLikeAction(videoId, action, email);
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
    onSuccess: async (data, variables) => {
      const queryKey = ["likedVideos", variables.email];
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, (videos) => {
        if (!videos) return videos;
        const remaining = videos.filter(
          (video) => video.video_id !== variables.videoId,
        );
        return variables.action === "like"
          ? [...remaining, { video_id: variables.videoId }]
          : remaining;
      });
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: handleApiError,
  });
};

export const useIsVideoLiked = (videoId) => {
  const { isAuthenticated, token, user } = authStore();

  return useQuery({
    queryKey: ["likedVideos", user?.email],
    queryFn: async ({ signal }) => {
      try {
        Sentry.addBreadcrumb({
          category: "likedVideo",
          message: "Fetching liked videos",
          level: "info",
        });

        const response = await fetchWithAuth(
          `/api/likes?email=${encodeURIComponent(user.email)}`,
          {
            signal,
          },
          user.email,
        );
        if (!response.ok) throw new Error("Unable to load liked videos");
        const data = await response.json();
        return data.likes || [];
      } catch (error) {
        if (!signal?.aborted) {
          Sentry.captureException(error);
          console.error("Failed to fetch like status", error);
        }
        throw error;
      }
    },
    select: (videos) => videos.some((video) => video.video_id === videoId),
    enabled: Boolean(isAuthenticated && token && user?.email && videoId),
    staleTime: STALE_TIME,
    gcTime: CACHE_TIME,
    refetchOnWindowFocus: false,
    retry: 1,
  });
};

export const useSavedVideoMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ videoId, action, email }) => {
      try {
        Sentry.addBreadcrumb({
          category: "saved-videos",
          message: `${action} saved video`,
          level: "info",
        });

        await ensureServerSession(email);
        return await setSavedVideoAction(videoId, action, email);
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
    onSuccess: async (data, variables) => {
      const queryKey = ["savedVideos", variables.email];
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, (videos) => {
        if (!videos) return videos;
        const remaining = videos.filter(
          (video) => video.video_id !== variables.videoId,
        );
        return variables.action === "add"
          ? [...remaining, { video_id: variables.videoId }]
          : remaining;
      });
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: handleApiError,
  });
};

export const useIsInSavedVideos = (videoId) => {
  const { isAuthenticated, token, user } = authStore();

  return useQuery({
    queryKey: ["savedVideos", user?.email],
    queryFn: async ({ signal }) => {
      try {
        Sentry.addBreadcrumb({
          category: "saved-video",
          message: "Fetching saved videos",
          level: "info",
        });

        const response = await fetchWithAuth(
          `/api/saved-videos?email=${encodeURIComponent(user.email)}`,
          {
            signal,
          },
          user.email,
        );
        if (!response.ok) throw new Error("Unable to load saved videos");
        const data = await response.json();
        return data.savedVideos || [];
      } catch (error) {
        if (!signal?.aborted) {
          Sentry.captureException(error);
          console.error("Failed to fetch saved video status", error);
        }
        throw error;
      }
    },
    select: (videos) => videos.some((video) => video.video_id === videoId),
    enabled: Boolean(isAuthenticated && token && user?.email && videoId),
    staleTime: STALE_TIME,
    gcTime: CACHE_TIME,
    refetchOnWindowFocus: false,
    retry: 1,
  });
};

export const useVideoMutation = () => {
  const queryClient = useQueryClient();
  const { token, user } = authStore();

  return useMutation({
    mutationFn: async ({ type, videoId, data }) => {
      try {
        if (!token || !user?.email) {
          throw new Error("You must be signed in to manage videos");
        }

        Sentry.addBreadcrumb({
          category: "user-videos",
          message: `${type} video operation`,
          level: "info",
        });

        if (type === "create") {
          const response = await fetchWithAuth("/api/videos", {
            method: "POST",
            body: data,
          }, user.email);

          if (!response.ok) throw new Error(`Failed to ${type} video`);
          return response.json();
        } else if (type === "delete") {
          await ensureServerSession(user.email);
          return await deleteVideoAction(videoId, user.email);
        } else {
          throw new Error("Unsupported video operation");
        }
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["userVideos"] });
    },
  });
};

export const useSubscribeMutation = () => {
  const queryClient = useQueryClient();
  const { user } = authStore();

  return useMutation({
    mutationFn: async ({ channelId, action, channelTitle }) => {
      try {
        if (!user?.email) {
          throw new Error("User email required");
        }

        Sentry.addBreadcrumb({
          category: "subscriptions",
          message: `${action} subscription`,
          level: "info",
        });

        await ensureServerSession(user.email);
        return await setSubscriptionAction(channelId, channelTitle, action, user.email);
      } catch (error) {
        Sentry.captureException(error);
        throw error;
      }
    },
    onSuccess: async (data, variables) => {
      const queryKey = ["isSubscribed", variables.channelId, variables.email || user.email];
      queryClient.setQueryData(queryKey, variables.action === "add");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["subscriptions"] }),
        queryClient.invalidateQueries({ queryKey }),
      ]);
    },
    onError: handleApiError,
  });
};

export const useIsSubscribed = (channelId) => {
  const { isAuthenticated, token, user } = authStore();

  return useQuery({
    queryKey: ["isSubscribed", channelId, user?.email],
    queryFn: async ({ signal }) => {
      try {
        Sentry.addBreadcrumb({
          category: "subscriptions",
          message: "Checking subscription status",
          level: "info",
        });
        const response = await fetchWithAuth(
          `/api/subscriptions?channelId=${encodeURIComponent(channelId)}&email=${encodeURIComponent(
            user.email,
          )}`,
          { signal },
          user.email,
        );
        if (!response.ok)
          throw new Error("Failed to check subscription status");
        const data = await response.json();
        return data.isSubscribed ?? false;
      } catch (error) {
        handleApiError(error);
      }
    },
    enabled: Boolean(isAuthenticated && token && user?.email && channelId),
    staleTime: STALE_TIME,
    gcTime: CACHE_TIME,
    refetchOnWindowFocus: false,
    retry: 1,
  });
};
