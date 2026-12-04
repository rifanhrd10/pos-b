/**
 * Normalize image URLs for browser preview (e.g., convert Google Drive sharing links
 * into direct thumbnail image URLs that can render inside <img> tags).
 */
export function resolvePreviewImageUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const driveMatch =
    trimmed.match(/drive\.google\.com\/file\/d\/([^/?]+)/i) ||
    trimmed.match(/drive\.google\.com\/open\?id=([^&]+)/i);
  if (driveMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w800`;
  }

  return trimmed;
}
