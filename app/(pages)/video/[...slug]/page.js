import { cache } from "react";
import VideoPageClient from "@/components/feature/VideoPage";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/lib/supabaseConfig";
import { getBaseUrl } from "@/lib/server/getBaseUrl";
import { fetchYouTube } from "@/lib/server/youtube";

const isUuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );

const toHttpsUrl = (url) =>
  typeof url === "string" ? url.replace(/^http:\/\//, "https://") : url;

const getUploadedVideoThumbnail = (video) => {
  if (video.thumbnail_url) return toHttpsUrl(video.thumbnail_url);
};

const mapUploadedVideo = (video) => ({
  id: video.id,
  isUserVideo: true,
  videoUrl: video.video_url,
  snippet: {
    title: video.title,
    description: video.description || "",
    channelId: video.user_id,
    channelTitle: "User upload",
    publishedAt: video.created_at,
    thumbnails: {
      default: { url: getUploadedVideoThumbnail(video) },
      high: { url: getUploadedVideoThumbnail(video) },
      maxres: { url: getUploadedVideoThumbnail(video) },
    },
  },
  statistics: {
    viewCount: "0",
  },
  contentDetails: {},
});

const getUploadedVideoData = async (videoId) => {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("videos")
    .select("*")
    .eq("id", videoId)
    .single();

  if (error || !data) return null;
  return mapUploadedVideo(data);
};

// Function to fetch video data on the server
// Function is wrapped in React cache to deduplicate requests
const getVideoData = cache(async (videoId) => {
  if (!videoId) {
    return null;
  }

  if (isUuid(videoId)) return getUploadedVideoData(videoId);
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  try {
    const data = await fetchYouTube("videos", {
      part: "snippet,statistics,contentDetails",
      id: videoId,
    }, { revalidate: 300, tags: ["youtube-video"] });
    return data?.items?.[0] || null;
  } catch {
    console.error("Unable to load YouTube video details.");
    return null;
  }
});

// Dynamically generate metadata
export async function generateMetadata({ params }) {
  const awaitedParam = await params;
  const [videoId, channelIdentifier] = awaitedParam.slug || [];

  if (!videoId) {
    return { title: "Video Not Found" };
  }

  const videoData = await getVideoData(videoId);

  if (!videoData) {
    return {
      title: "Video Not Found",
      description: "The requested video could not be found.",
    };
  }

  const baseUrl = await getBaseUrl();
  const pageUrl = `${baseUrl}/video/${videoId}/${
    encodeURIComponent(channelIdentifier || videoData.snippet.channelId)
  }`;
  const thumbnailUrl =
    videoData.snippet.thumbnails?.maxres?.url ||
    videoData.snippet.thumbnails?.high?.url ||
    videoData.snippet.thumbnails?.default?.url;

  return {
    title: videoData.snippet.title,
    description: videoData.snippet.description.substring(0, 200),
    creator: videoData.snippet.channelTitle || "FunBx",
    keywords: [
      videoData.snippet.title,
      videoData.snippet.channelTitle,
      "video",
      "watch",
    ],
    url: pageUrl,
    openGraph: {
      type: "video.other",
      title: videoData.snippet.title,
      description: videoData.snippet.description.substring(0, 200),
      url: pageUrl,
      images: thumbnailUrl
        ? [
            {
              url: thumbnailUrl,
              width: 1280,
              height: 720,
              alt: videoData.snippet.title,
            },
          ]
        : [],
      videos: [
        {
          url: pageUrl,
          secure_url: pageUrl,
          type: "text/html",
          width: 1280,
          height: 720,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: videoData.snippet.title,
      description: videoData.snippet.description.substring(0, 200),
      creator: "@Mc_Cprian02",
      images: thumbnailUrl ? [thumbnailUrl] : [],
    },
  };
}

// A small component for the error state to keep the main component clean.
function VideoError() {
  return (
    <div className="p-4">
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col md:flex-row items-center justify-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          <span>Error loading video from server. Please try again later.</span>
        </AlertDescription>
      </Alert>
    </div>
  );
}

export default async function VideoPage({ params }) {
  const awaitedParam = await params;
  const [videoId, channelTitle] = awaitedParam.slug || [];

  // A videoId is required to fetch data.
  if (!videoId) {
    return <VideoError />;
  }

  const videoData = await getVideoData(videoId);

  // If data fetching fails or the video doesn't exist, show an error.
  // The channelTitle is also required to render the client component.
  if (!videoData || !channelTitle) {
    return <VideoError />;
  }

  return <VideoPageClient videoId={videoId} initialVideoData={videoData} />;
}
