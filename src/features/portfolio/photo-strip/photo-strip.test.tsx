import { inspect } from "node:util";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listGalleryPhotos } from "@/features/gallery/list-photos/list-photos";
import type { GalleryPhoto } from "@/features/gallery/photo";
import { PhotoStrip } from "@/features/portfolio/photo-strip/photo-strip";

vi.mock("@/features/gallery/list-photos/list-photos", () => ({ listGalleryPhotos: vi.fn() }));

const photo: GalleryPhoto = {
  id: "photo-1",
  caption: "朝の港",
  takenAt: null,
  exif: null,
  width: 1500,
  height: 1000,
  variants: [{ url: "https://photos.example.com/1.webp", width: 1500, height: 1000 }],
};

describe("PhotoStrip", () => {
  const consoleError = vi.spyOn(console, "error");
  const consoleWarn = vi.spyOn(console, "warn");

  beforeEach(() => {
    vi.useFakeTimers();
    consoleError.mockImplementation(() => {});
    consoleWarn.mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it("取得に失敗したら節を出さず、接続文字列をログに書かない", async () => {
    const databaseUrl = "postgresql://user:secret-pw@db.example.com:5432/app";
    vi.mocked(listGalleryPhotos).mockRejectedValue(
      Object.assign(new TypeError(`Invalid URL: ${databaseUrl}`), {
        code: "ERR_INVALID_URL",
        input: databaseUrl,
        cause: new Error(databaseUrl),
      }),
    );

    expect(await PhotoStrip()).toBeNull();

    const logged = inspect([...consoleError.mock.calls, ...consoleWarn.mock.calls], { depth: 10 });
    expect(logged).toContain("ERR_INVALID_URL");
    expect(logged).not.toContain("secret-pw");
    expect(logged).not.toContain("postgresql://");
  });

  it("Drizzle に包まれた接続エラーは、元のエラーの種類をログに書く", async () => {
    vi.mocked(listGalleryPhotos).mockRejectedValue(
      new Error("Failed query", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) }),
    );

    expect(await PhotoStrip()).toBeNull();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), "ECONNREFUSED");
  });

  it("3 秒以内に応答がなければ節を出さない", async () => {
    vi.mocked(listGalleryPhotos).mockReturnValue(new Promise(() => {}));

    const strip = PhotoStrip();
    await vi.advanceTimersByTimeAsync(3000);

    expect(await strip).toBeNull();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), "PHOTO_TIMEOUT");
  });

  it("取得できたら写真を並べ、打ち切り用のタイマーを残さない", async () => {
    vi.mocked(listGalleryPhotos).mockResolvedValue([photo]);

    const strip = await PhotoStrip();
    expect(vi.getTimerCount()).toBe(0);

    render(strip);
    expect(screen.getByRole("img", { name: "朝の港" })).toBeInTheDocument();
  });
});
