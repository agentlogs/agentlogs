const RASTER_IMAGE_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export function getRasterImageMediaType(mediaType: string): string | null {
  const normalizedMediaType = mediaType.split(";", 1)[0].trim().toLowerCase();
  return RASTER_IMAGE_MEDIA_TYPES.has(normalizedMediaType) ? normalizedMediaType : null;
}
