"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/", label: "Generate" },
  { href: "/library", label: "Library" },
  { href: "/captions", label: "Caption styles" },
  { href: "/posts", label: "Posts" },
  { href: "/calendar", label: "Calendar" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/settings", label: "Settings" },
];

function NavLinks() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/songs") : pathname.startsWith(href));
  return nav.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      className={cn("rounded-md px-3 py-2.5 text-sm", active(item.href) ? "bg-secondary font-semibold" : "hover:bg-secondary/60")}
    >
      {item.label}
    </Link>
  ));
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-wrap">
      {/* On wide screens the menu stays in place while the page scrolls. */}
      <nav
        aria-label="Main"
        className="flex flex-[1_1_200px] flex-col gap-1 border-r bg-card px-4 py-6 md:sticky md:top-0 md:h-screen md:max-w-60 md:self-start md:overflow-y-auto"
      >
        <div className="px-3 pb-5 text-[15px] font-extrabold leading-tight tracking-wide">VIDEO GENERATOR 3000</div>
        <Suspense
          fallback={nav.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-md px-3 py-2.5 text-sm hover:bg-secondary/60">
              {item.label}
            </Link>
          ))}
        >
          <NavLinks />
        </Suspense>
      </nav>
      <main className="min-w-0 flex-[999_1_560px] p-6 md:p-8">{children}</main>
    </div>
  );
}
