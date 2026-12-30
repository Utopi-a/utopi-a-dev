/** HEIC は type が空の環境がある。 */
export function imageFiles({ files }: { files: FileList | null }) {
  return [...(files ?? [])].filter(
    (file) => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name),
  );
}
