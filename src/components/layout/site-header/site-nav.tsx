"use client";

import { usePathname } from "next/navigation";
import { SiteNavDesktop } from "@/components/layout/site-header/site-nav-desktop";
import { SiteNavMobileSheet } from "@/components/layout/site-header/site-nav-mobile-sheet";
import type { PublicNavItem } from "@/features/portfolio/site-config";

type SiteNavProps = {
  items: ReadonlyArray<PublicNavItem>;
};

export function SiteNav({ items }: SiteNavProps) {
  const pathname = usePathname();

  return (
    <>
      <SiteNavDesktop items={items} pathname={pathname} />
      <SiteNavMobileSheet items={items} pathname={pathname} />
    </>
  );
}
