export function buildMarkdownLink({ title, url }: { title: string; url: string }) {
  const text = title
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]`*_<>&~$!^]/g, "\\$&");
  return `[${text}](${url})`;
}
