import { NextResponse } from "next/server";
import { appOrigin, getUserSession } from "@/lib/auth";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== appOrigin()) {
    return new Response("Invalid request origin", { status: 403 });
  }
  const session = await getUserSession();
  session.destroy();
  return NextResponse.redirect(appOrigin(), 303);
}
