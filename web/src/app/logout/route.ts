import { NextResponse } from "next/server";
import { appOrigin, getUserSession } from "@/lib/auth";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  // The no-referrer policy makes same-origin form submissions send Origin: null.
  const sameOriginWithoutReferrer = origin === "null" && request.headers.get("sec-fetch-site") === "same-origin";
  if (origin !== appOrigin() && !sameOriginWithoutReferrer) {
    return new Response("Invalid request origin", { status: 403 });
  }
  const session = await getUserSession();
  session.destroy();
  return NextResponse.redirect(appOrigin(), 303);
}
