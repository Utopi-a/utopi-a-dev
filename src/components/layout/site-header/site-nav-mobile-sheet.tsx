"use client";

import { MenuIcon } from "lucide-react";
import Link from "next/link";
import { isNavActive } from "@/components/layout/site-header/is-nav-active";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { PublicNavItem } from "@/features/portfolio/site-config";
import { SocialLinks } from "@/features/portfolio/social-links/social-links";
import { cn } from "@/lib/cn";
import { siteFontVariables } from "@/lib/theme/site-fonts";
import { ThemeToggle } from "@/lib/theme/theme-toggle";

type SiteNavMobileSheetProps = {
  items: ReadonlyArray<PublicNavItem>;
  pathname: string;
};

export function SiteNavMobileSheet({ items, pathname }: SiteNavMobileSheetProps) {
  return (
    <Sheet>
      <SheetTrigger asChild className="md:hidden">
        <Button variant="ghost" size="icon" aria-label="メニューを開く" className="-mr-2">
          <MenuIcon className="size-5" />
        </Button>
      </SheetTrigger>
      {/* シートは body 直下へポータルされ、レイアウトの書体と文字の段を継承しないため個別に付ける */}
      <SheetContent
        side="right"
        className={cn("site flex w-[min(100%,20rem)] flex-col gap-0 p-0", siteFontVariables)}
      >
        <SheetHeader className="sr-only">
          <SheetTitle>メニュー</SheetTitle>
          <SheetDescription>サイト内のページへ移動</SheetDescription>
        </SheetHeader>

        {/* 横向きなど低い画面ではリンクだけをスクロールし、閉じるボタンとフッターを常に残す */}
        <nav
          className="mt-15 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-1"
          aria-label="モバイル"
        >
          {items.map((item) => {
            const active = isNavActive({ pathname, href: item.href });

            return (
              <SheetClose key={item.href} asChild>
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className="site-sheet-link"
                >
                  {item.label}
                </Link>
              </SheetClose>
            );
          })}
        </nav>

        <SheetFooter className="mt-auto shrink-0 p-0">
          <div className="flex w-full items-center justify-between gap-4 border-t border-border px-6 py-5">
            <SocialLinks />
            <ThemeToggle />
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
