import type { SocialBrandIconId } from "@/features/portfolio/social-icons/social-brand-icon";

export const siteProfile = {
  name: "ゆーとぴあ",
  avatarSrc: "/utopia-avatar.webp",
} as const;

export const publicNavItems = [
  { href: "/about", label: "About" },
  { href: "/blog", label: "Blog" },
  { href: "/work", label: "Works" },
  { href: "/gallery", label: "Gallery" },
  { href: "/music", label: "Music" },
  { href: "/lab", label: "Lab" },
] as const;

export type PublicNavItem = (typeof publicNavItems)[number];

export const socialLinks: ReadonlyArray<{
  href: string;
  label: string;
  icon: SocialBrandIconId;
}> = [
  {
    href: "https://twitter.com/ITF_biol21",
    label: "X (Twitter)",
    icon: "x",
  },
  {
    href: "https://github.com/Utopi-a",
    label: "GitHub",
    icon: "github",
  },
];
