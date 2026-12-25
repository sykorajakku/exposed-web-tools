import * as oauth from "oauth4webapi";
import { NextResponse } from "next/server";
import { appOrigin, getTransaction, getUserSession, oidcConfiguration, safeReturnTo } from "@/lib/auth";

export async function GET(request: Request) {
  let stage = "transaction validation";
  try {
    const transaction = await getTransaction();
    const { state, nonce, codeVerifier, returnTo } = transaction;
    transaction.destroy();
    if (!state || !nonce || !codeVerifier) throw new Error("Missing login transaction");

    stage = "provider discovery";
    const { as, client, clientAuth, redirectUri } = await oidcConfiguration();
    stage = "authorization response validation";
    const params = oauth.validateAuthResponse(as, client, new URL(request.url), state);
    stage = "token exchange";
    const response = await oauth.authorizationCodeGrantRequest(
      as, client, clientAuth, params, redirectUri, codeVerifier,
    );
    const token = await oauth.processAuthorizationCodeResponse(as, client, response, {
      expectedNonce: nonce,
      requireIdToken: true,
    });
    stage = "ID token signature validation";
    await oauth.validateApplicationLevelSignature(as, response);
    const claims = oauth.getValidatedIdTokenClaims(token);
    if (!claims?.sub) throw new Error("Missing subject");

    stage = "userinfo validation";
    const userInfoResponse = await oauth.userInfoRequest(as, client, token.access_token);
    const userInfo = await oauth.processUserInfoResponse(as, client, claims.sub, userInfoResponse);
    stage = "BattleTag validation";
    const battleTag = typeof userInfo.battletag === "string" && userInfo.battletag
      ? userInfo.battletag
      : userInfo.battle_tag;
    if (typeof battleTag !== "string" || !battleTag) {
      throw new Error("Missing BattleTag");
    }

    stage = "session creation";
    const session = await getUserSession();
    session.user = {
      sub: claims.sub,
      battleTag,
      accessToken: token.access_token,
      expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined,
    };
    await session.save();
    return NextResponse.redirect(new URL(safeReturnTo(returnTo), appOrigin()));
  } catch {
    console.error(`Battle.net login failed during ${stage}.`);
    return NextResponse.redirect(`${appOrigin()}/?login=failed`);
  }
}
