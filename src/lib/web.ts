export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
  links: { text: string; url: string }[];
}

export function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc00:") ||
      host.startsWith("fd00:") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export async function crawlUrl(rawUrl: string): Promise<CrawledPage> {
  const parsed = isSafePublicUrl(rawUrl);
  if (!parsed) {
    throw new Error("Invalid or restricted URL.");
  }

  const res = await fetch(parsed.toString(), {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8",
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${parsed.hostname}`);
  }

  const contentType = res.headers.get("content-type") || "";
  const raw = await res.text();

  if (!contentType.includes("html")) {
    return {
      url: res.url || parsed.toString(),
      title: parsed.hostname,
      text: raw.slice(0, 7000),
      links: [],
    };
  }

  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtml(titleMatch[1].replace(/\s+/g, " ").trim()) : parsed.hostname;

  const links: { text: string; url: string }[] = [];
  const linkRe = /<a\s+[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(raw)) !== null && links.length < 8) {
    const label = decodeHtml(m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    if (label && label.length > 2) {
      links.push({ text: label.slice(0, 80), url: m[1] });
    }
  }

  const cleaned = decodeHtml(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  ).slice(0, 7000);

  return {
    url: res.url || parsed.toString(),
    title,
    text: cleaned,
    links,
  };
}

export async function searchWeb(query: string): Promise<WebSearchResult[]> {
  const results: WebSearchResult[] = [];
  const q = query.trim();
  if (!q) return results;

  const [newsRes, wikiRes] = await Promise.allSettled([
    fetch(
      `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`,
      { signal: AbortSignal.timeout(7_000) }
    ).then((r) => (r.ok ? r.text() : "")),
    fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        q
      )}&format=json&srlimit=3`,
      { signal: AbortSignal.timeout(7_000) }
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (newsRes.status === "fulfilled" && newsRes.value) {
    const itemRe = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?(?:<pubDate>([\s\S]*?)<\/pubDate>)?[\s\S]*?<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(newsRes.value)) !== null && results.length < 4) {
      const title = decodeHtml(m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim());
      const url = m[2].trim();
      const date = m[3] ? m[3].trim() : "";
      if (title && url) {
        results.push({ title, url, snippet: date ? `News (${date})` : "News" });
      }
    }
  }

  if (wikiRes.status === "fulfilled" && wikiRes.value?.query?.search) {
    for (const s of wikiRes.value.query.search as { title: string; snippet?: string }[]) {
      if (results.length >= 6) break;
      const cleanSnippet = decodeHtml((s.snippet || "").replace(/<[^>]+>/g, "").trim());
      results.push({
        title: `${s.title} — Wikipedia`,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, "_"))}`,
        snippet: cleanSnippet,
      });
    }
  }

  return results;
}
