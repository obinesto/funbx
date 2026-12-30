import { NextResponse } from "next/server";
import { getSearchVideos } from "@/lib/server/youtube";

export async function GET(request) {
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query || query.length > 200) {
    return NextResponse.json({ error: "Enter a search of 1 to 200 characters." }, { status: 400 });
  }

  try {
    return NextResponse.json(await getSearchVideos(query));
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to load search results." },
      { status: error.status || 502 },
    );
  }
}
