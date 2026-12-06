import { NextRequest, NextResponse } from "next/server";
import { getGoogleRedirectUri, setGoogleSessionCookie } from "@/lib/google";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");

  if (error) {
    return NextResponse.redirect(new URL(`/?auth_error=${encodeURIComponent(error)}`, req.nextUrl.origin));
  }
  if (!code) {
    return NextResponse.redirect(new URL("/?auth_error=missing_code", req.nextUrl.origin));
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/?auth_error=missing_google_credentials", req.nextUrl.origin));
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: getGoogleRedirectUri(req.nextUrl.origin),
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(new URL("/?auth_error=token_exchange_failed", req.nextUrl.origin));
  }

  const data = await tokenRes.json();
  await setGoogleSessionCookie({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expiry_date: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope || "",
  });

  return NextResponse.redirect(new URL("/?auth=connected", req.nextUrl.origin));
}
