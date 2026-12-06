import crypto from "crypto";
import { cookies } from "next/headers";
import type {
  CalendarEventDraft,
  CalendarEventItem,
  YouTubeCommentItem,
  YouTubeSummary,
  YouTubeVideoItem,
} from "./types";

const COOKIE_NAME = "ultron_google_session";

export const GOOGLE_READ_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];
export const GOOGLE_CALENDAR_WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export interface GoogleSession {
  access_token: string;
  refresh_token?: string;
  expiry_date: number;
  scope: string;
}

function getSessionSecret(): string {
  // shortcut: falls back to an ephemeral dev secret if SESSION_SECRET is unset locally; always set SESSION_SECRET in production.
  return process.env.SESSION_SECRET || "ultron-dev-fallback-secret-change-in-prod";
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(payloadB64).digest("base64url");
}

export function encodeSession(session: GoogleSession): string {
  const b64 = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const sig = signPayload(b64);
  return `${b64}.${sig}`;
}

export function decodeSession(raw: string | undefined): GoogleSession | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const b64 = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = signPayload(b64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as GoogleSession;
  } catch {
    return null;
  }
}

export function getGoogleRedirectUri(requestOrigin: string): string {
  return process.env.GOOGLE_REDIRECT_URI || `${requestOrigin}/api/auth/google/callback`;
}

export function buildGoogleAuthUrl(requestOrigin: string, includeCalendarWrite = false): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is not configured.");
  const scopes = includeCalendarWrite
    ? [...GOOGLE_READ_SCOPES, GOOGLE_CALENDAR_WRITE_SCOPE]
    : GOOGLE_READ_SCOPES;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGoogleRedirectUri(requestOrigin),
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function setGoogleSessionCookie(session: GoogleSession): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, encodeSession(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearGoogleSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function getValidGoogleSession(): Promise<GoogleSession | null> {
  const store = await cookies();
  const session = decodeSession(store.get(COOKIE_NAME)?.value);
  if (!session) return null;

  // Refresh if expiring within 60 seconds
  if (Date.now() < session.expiry_date - 60_000) {
    return session;
  }

  if (!session.refresh_token || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return null;
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: session.refresh_token,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) return null;
  const data = await res.json();
  const updated: GoogleSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || session.refresh_token,
    expiry_date: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope || session.scope,
  };
  await setGoogleSessionCookie(updated);
  return updated;
}

export function hasCalendarWriteScope(session: GoogleSession | null): boolean {
  if (!session?.scope) return false;
  return (
    session.scope.includes(GOOGLE_CALENDAR_WRITE_SCOPE) ||
    session.scope.includes("https://www.googleapis.com/auth/calendar")
  );
}

export async function fetchTodayMeetings(
  accessToken: string,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem[]> {
  // Compute start and end of "today" in the user's timezone
  const now = new Date();
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const timeMin = new Date(`${dateParts}T00:00:00`).toISOString();
  const timeMax = new Date(`${dateParts}T23:59:59`).toISOString();

  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    timeZone,
    maxResults: "20",
  });

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Calendar API error (${res.status}): ${msg.slice(0, 200)}`);
  }

  const data = await res.json();
  return (data.items ?? []).map(
    (item: {
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      location?: string;
      htmlLink?: string;
    }) => ({
      id: item.id,
      summary: item.summary || "(Untitled Event)",
      start: item.start?.dateTime || item.start?.date || "",
      end: item.end?.dateTime || item.end?.date || "",
      location: item.location,
      htmlLink: item.htmlLink,
    })
  );
}

export async function createCalendarEvent(
  accessToken: string,
  draft: CalendarEventDraft,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem> {
  const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      summary: draft.summary,
      description: draft.description || "Scheduled by ULTRON",
      start: { dateTime: draft.startIso, timeZone },
      end: { dateTime: draft.endIso, timeZone },
    }),
  });

  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`Calendar create error (${res.status}): ${msg.slice(0, 200)}`);
  }

  const item = await res.json();
  return {
    id: item.id,
    summary: item.summary,
    start: item.start?.dateTime || item.start?.date || draft.startIso,
    end: item.end?.dateTime || item.end?.date || draft.endIso,
    htmlLink: item.htmlLink,
  };
}

export async function fetchYouTubeSummary(accessToken: string): Promise<YouTubeSummary> {
  const headers = { Authorization: `Bearer ${accessToken}` };

  const chanRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true",
    { headers }
  );
  if (!chanRes.ok) {
    const msg = await chanRes.text();
    throw new Error(`YouTube channel error (${chanRes.status}): ${msg.slice(0, 200)}`);
  }
  const chanData = await chanRes.json();
  const channel = chanData.items?.[0];
  if (!channel) {
    throw new Error("No YouTube channel found for this Google account.");
  }

  const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
  let latestVideos: YouTubeVideoItem[] = [];
  const topComments: YouTubeCommentItem[] = [];

  if (uploadsPlaylistId) {
    const plRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(
        uploadsPlaylistId
      )}&maxResults=5`,
      { headers }
    );
    if (plRes.ok) {
      const plData = await plRes.json();
      const videoIds: string[] = (plData.items ?? [])
        .map((i: { contentDetails?: { videoId?: string } }) => i.contentDetails?.videoId)
        .filter(Boolean);

      if (videoIds.length > 0) {
        const vidRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${videoIds.join(",")}`,
          { headers }
        );
        if (vidRes.ok) {
          const vidData = await vidRes.json();
          latestVideos = (vidData.items ?? []).map(
            (v: {
              id: string;
              snippet?: { title?: string; publishedAt?: string };
              statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
            }) => ({
              id: v.id,
              title: v.snippet?.title || "Untitled",
              publishedAt: v.snippet?.publishedAt || "",
              views: v.statistics?.viewCount || "0",
              likes: v.statistics?.likeCount || "0",
              commentsCount: v.statistics?.commentCount || "0",
            })
          );

          // Fetch top comments for the most recent 2 videos
          for (const vid of latestVideos.slice(0, 2)) {
            const cRes = await fetch(
              `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(
                vid.id
              )}&order=relevance&maxResults=5`,
              { headers }
            );
            if (cRes.ok) {
              const cData = await cRes.json();
              for (const t of cData.items ?? []) {
                const top = t.snippet?.topLevelComment?.snippet;
                if (top) {
                  topComments.push({
                    id: t.id,
                    videoTitle: vid.title,
                    author: top.authorDisplayName || "Viewer",
                    text: top.textDisplay || "",
                    likes: top.likeCount || 0,
                  });
                }
              }
            }
          }
        }
      }
    }
  }

  return {
    channelTitle: channel.snippet?.title || "Your Channel",
    subscribers: channel.statistics?.subscriberCount || "0",
    totalViews: channel.statistics?.viewCount || "0",
    videoCount: channel.statistics?.videoCount || "0",
    latestVideos,
    topComments: topComments.slice(0, 8),
  };
}
