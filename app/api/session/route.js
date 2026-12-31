import { NextResponse } from "next/server";
import { getFirebaseAdminAuth } from "@/lib/firebase/firebaseAdmin";
import { getCurrentUser, SESSION_COOKIE_NAME } from "@/lib/authConfig";
import env from "@/lib/envConfig";

const SESSION_DURATION = 1000 * 60 * 60 * 24 * 5;

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(
    user ? { uid: user.uid } : { error: "Session unavailable" },
    {
      status: user ? 200 : 401,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

export async function POST(request) {
  try {
    const { idToken } = await request.json();

    if (typeof idToken !== "string" || !idToken || idToken.length > 8192) {
      return NextResponse.json({ error: "ID token is required" }, { status: 400 });
    }

    const expiresAt = Date.now() + SESSION_DURATION;
    const sessionCookie = await getFirebaseAdminAuth().createSessionCookie(idToken, {
      expiresIn: SESSION_DURATION,
    });

    const response = NextResponse.json({ success: true, expiresAt });
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: sessionCookie,
      httpOnly: true,
      secure: env.runtime.isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DURATION / 1000,
    });

    // A non-sensitive hint lets guest tabs clear a leftover cookie on startup.
    response.cookies.set("funbx_session", "1", {
      secure: env.runtime.isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DURATION / 1000,
    });
    return response;
  } catch (error) {
    console.error("Failed to create session cookie:", error.code || "unknown");
    return NextResponse.json({ error: "Invalid ID token" }, { status: 401 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.headers.set("Cache-Control", "private, no-store");
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: env.runtime.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  response.cookies.delete("funbx_session");
  return response;
}
