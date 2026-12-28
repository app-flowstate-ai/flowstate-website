// Serve /assets/media/* with byte-range support.
// Safari will not play MP4 unless Range requests return 206 Partial Content
// and Accept-Ranges: bytes. Cloudflare Pages static assets currently answer
// Range with 200 and no Accept-Ranges, which leaves the preview windows blank.

interface Env {
  ASSETS: Fetcher;
}

const CACHE_CONTROL = "public, max-age=86400";

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const url = new URL(request.url);
  const assetResponse = await env.ASSETS.fetch(
    new Request(url.toString(), { method: "GET" }),
  );

  if (!assetResponse.ok) {
    return assetResponse;
  }

  const buffer = await assetResponse.arrayBuffer();
  const total = buffer.byteLength;
  const contentType =
    assetResponse.headers.get("Content-Type") || contentTypeFor(url.pathname);

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": contentType,
    "Cache-Control": CACHE_CONTROL,
  });

  if (request.method === "HEAD") {
    headers.set("Content-Length", String(total));
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get("Range");
  if (!rangeHeader) {
    headers.set("Content-Length", String(total));
    return new Response(buffer, { status: 200, headers });
  }

  const range = parseRange(rangeHeader, total);
  if (!range) {
    headers.set("Content-Range", `bytes */${total}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const chunk = buffer.slice(range.start, range.end + 1);
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
  headers.set("Content-Length", String(chunk.byteLength));
  return new Response(chunk, { status: 206, headers });
};

function parseRange(
  header: string,
  total: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || total <= 0) return null;

  const startRaw = match[1];
  const endRaw = match[2];

  if (startRaw === "" && endRaw === "") return null;

  let start: number;
  let end: number;

  if (startRaw === "") {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(total - suffix, 0);
    end = total - 1;
  } else {
    start = Number(startRaw);
    end = endRaw === "" ? total - 1 : Number(endRaw);
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= total
  ) {
    return null;
  }

  return { start, end: Math.min(end, total - 1) };
}

function contentTypeFor(pathname: string): string {
  if (pathname.endsWith(".mp4")) return "video/mp4";
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}
