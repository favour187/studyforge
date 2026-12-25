"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn, relativeTime } from "@/lib/utils";
import { Avatar, Badge } from "@/components/ui";
import {
  LayoutDashboard,
  FileText,
  Users,
  Bot,
  MessagesSquare,
  CalendarCheck,
  BarChart3,
  User,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  GraduationCap,
  BookOpen,
  ChevronRight,
} from "lucide-react";

export type ShellUser = {
  id: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  examTrack: string | null;
};

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  group: string;
  mobile?: boolean;
};

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, group: "Study", mobile: true },
  { href: "/exams", label: "Exams & Practice", icon: FileText, group: "Study", mobile: true },
  { href: "/classrooms", label: "AI Classrooms", icon: GraduationCap, group: "Study" },
  { href: "/library", label: "Books Library", icon: BookOpen, group: "Study" },
  { href: "/rooms", label: "Study Rooms", icon: Users, group: "Collaborate", mobile: true },
  { href: "/tutor", label: "AI Tutor", icon: Bot, group: "Collaborate", mobile: true },
  { href: "/communities", label: "Communities", icon: MessagesSquare, group: "Collaborate" },
  { href: "/planner", label: "Planner", icon: CalendarCheck, group: "Improve" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, group: "Improve" },
  { href: "/profile", label: "Profile", icon: User, group: "Account" },
  { href: "/settings", label: "Settings", icon: Settings, group: "Account" },
];

const GROUPS = ["Study", "Collaborate", "Improve", "Account"];

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5" aria-label="StudyForge dashboard">
      <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-primary text-white">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M6 10v4.5c0 1.5 2.7 3 6 3s6-1.5 6-3V10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M21 7.5v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      <span className="text-[1.0625rem] font-semibold tracking-tight">
        Study<span className="text-primary">Forge</span>
      </span>
    </Link>
  );
}

function NavLinks({ onNavigate, collapsed }: { onNavigate?: () => void; collapsed?: boolean }) {
  const pathname = usePathname();
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6 pt-4 scroll-thin" aria-label="Main navigation">
      {GROUPS.map((group) => {
        const items = NAV.filter((n) => n.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group}>
            {!collapsed && (
              <p className="px-2.5 pb-1.5 text-[0.625rem] font-semibold uppercase tracking-[0.09em] text-ink-faint">
                {group}
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "relative flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-primary-soft text-primary"
                          : "text-ink-muted hover:bg-canvas hover:text-ink",
                      )}
                    >
                      <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={active ? 2.2 : 1.9} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                      {active && !collapsed && (
                        <span
                          className="absolute -right-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-l-full bg-primary"
                          aria-hidden
                        />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[0.5625rem] font-bold text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function useUnreadCount() {
  const [count, setCount] = React.useState(0);
  const load = React.useCallback(() => {
    fetch("/api/notifications?unreadOnly=1&limit=1")
      .then((r) => (r.ok ? r.json() : { total: 0 }))
      .then((d) => setCount(typeof d.total === "number" ? d.total : 0))
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    load();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(load, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(t);
    };
  }, [load]);

  return [count, load] as const;
}

export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [unread, refreshUnread] = useUnreadCount();
  const pathname = usePathname();
  const router = useRouter();
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => setMobileOpen(false), [pathname]);
  React.useEffect(() => setMenuOpen(false), [pathname]);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function logout() {
    await fetch("/api/auth/session", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  const current = NAV.find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));

  return (
    <div className="flex min-h-dvh bg-canvas">
      {/* ---------------------------------------------------- desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 items-center px-5">
          <Logo />
        </div>
        <NavLinks />
        <div className="border-t border-line p-3">
          <Link
            href="/profile"
            className="flex items-center gap-2.5 rounded-[9px] px-2 py-2 transition-colors hover:bg-canvas"
          >
            <Avatar name={user.displayName} src={user.avatarUrl} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{user.displayName}</span>
              <span className="block truncate text-[0.6875rem] text-ink-muted">{user.email}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
          </Link>
        </div>
      </aside>

      {/* ------------------------------------------------------- main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur-md sm:px-6 lg:h-16">
          <button
            type="button"
            className="rounded-lg p-2 text-ink-muted hover:bg-surface hover:text-ink lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="lg:hidden">
            <Logo />
          </div>

          <div className="hidden min-w-0 flex-1 items-center gap-2 lg:flex">
            <h1 className="truncate text-[0.9375rem] font-semibold">
              {current?.label ?? "StudyForge"}
            </h1>
            {user.examTrack ? (
              <Badge tone="primary" className="ml-1">
                {user.examTrack}
              </Badge>
            ) : null}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <Link
              href="/notifications"
              className="relative rounded-lg p-2 text-ink-muted transition-colors hover:bg-surface hover:text-ink"
              
            >
              <Bell className="h-[18px] w-[18px]" />
              <UnreadBadge count={unread} />
              <span className="sr-only">{`Notifications${unread > 0 ? `, ${unread} unread` : ""}`}</span>
            </Link>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="flex items-center gap-1 rounded-lg p-1 transition-colors hover:bg-surface"
              >
                <span className="sr-only">Account menu</span>
                <Avatar name={user.displayName} src={user.avatarUrl} size={30} />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-60 animate-scale-in overflow-hidden rounded-card border border-line bg-surface shadow-pop"
                >
                  <div className="border-b border-line px-4 py-3">
                    <p className="truncate text-sm font-semibold">{user.displayName}</p>
                    <p className="truncate text-xs text-ink-muted">{user.email}</p>
                  </div>
                  <div className="p-1.5">
                    {[
                      { href: "/profile", label: "View profile", icon: User },
                      { href: "/settings", label: "Account settings", icon: Settings },
                      { href: "/notifications", label: "Notifications", icon: Bell },
                    ].map((i) => (
                      <Link
                        key={i.href}
                        href={i.href}
                        role="menuitem"
                        className="flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-sm text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
                      >
                        <i.icon className="h-4 w-4" />
                        {i.label}
                      </Link>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={logout}
                      className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-sm text-danger transition-colors hover:bg-danger-soft"
                    >
                      <LogOut className="h-4 w-4" />
                      Log out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 pb-24 pt-5 sm:px-6 lg:pb-10">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
          >
            Skip to content
          </a>
          {children}
        </main>

        {/* mobile bottom nav */}
        <nav
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
          aria-label="Mobile navigation"
        >
          <ul className="flex">
            {NAV.filter((n) => n.mobile).map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <li key={item.href} className="flex-1">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex flex-col items-center gap-0.5 px-1 py-2.5 text-[0.625rem] font-medium transition-colors",
                      active ? "text-primary" : "text-ink-muted",
                    )}
                  >
                    <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.9} />
                    {item.href === "/rooms" ? "Rooms" : item.label.split(" ")[0]}
                  </Link>
                </li>
              );
            })}
            <li className="flex-1">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex w-full flex-col items-center gap-0.5 px-1 py-2.5 text-[0.625rem] font-medium text-ink-muted"
              >
                <Menu className="h-5 w-5" />
                More
              </button>
            </li>
          </ul>
        </nav>
      </div>

      {/* ---------------------------------------------------- mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div
            className="absolute inset-0 bg-dark/45 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 flex w-[272px] max-w-[85vw] animate-[slide-up_0.2s_ease-out] flex-col bg-surface shadow-pop">
            <div className="flex h-16 items-center justify-between px-5">
              <Logo />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-ink-muted hover:bg-canvas"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavLinks onNavigate={() => setMobileOpen(false)} />
            <div className="border-t border-line p-3">
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-sm font-medium text-danger hover:bg-danger-soft"
              >
                <LogOut className="h-4 w-4" />
                Log out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export { NavLinks };
