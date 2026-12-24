import * as oauth from "oauth4webapi";
import { NextResponse } from "next/server";
import { getTransaction, oidcConfiguration } from "@/lib/auth";

export async function GET() {
  try {
    const { as, client, redirectUri } = await oidcConfiguration();
    if (!as.authorization_endpoint) throw new Error("Missing authorization endpoint");

    const transaction = await getTransaction();
    transaction.state = oauth.generateRandomState();
    transaction.nonce = oauth.generateRandomNonce();
    transaction.codeVerifier = oauth.generateRandomCodeVerifier();
    const challenge = await oauth.calculatePKCECodeChallenge(transaction.codeVerifier);

    const url = new URL(as.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid",
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    await transaction.save();
    return NextResponse.redirect(url);
  } catch {
    console.error("Could not start Battle.net login. Check authentication configuration and provider availability.");
    return new Response("Unable to start login. Please try again later.", { status: 500 });
  }
}
