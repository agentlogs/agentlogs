import { expect, test } from "bun:test";
import { getRasterImageMediaType } from "./image-media-types";

test("recognizes the supported raster image media types", () => {
  for (const mediaType of ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]) {
    expect(getRasterImageMediaType(mediaType)).toBe(mediaType);
  }
  expect(getRasterImageMediaType(" IMAGE/PNG ")).toBe("image/png");
  expect(getRasterImageMediaType("image/png; charset=utf-8")).toBe("image/png");
});

test("rejects all other media types, including vector images and documents", () => {
  for (const mediaType of ["", "image/svg+xml", "text/html; charset=utf-8", "application/pdf"]) {
    expect(getRasterImageMediaType(mediaType)).toBeNull();
  }
});
