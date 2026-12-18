"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, CalendarCheck, FolderCheck, Headset, Lock, ShieldCheck } from "lucide-react";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDocUploadRoute = pathname.startsWith("/document-upload");

  const navItems = [
    {
      href: "/",
      label: "Schedule Call",
      icon: CalendarCheck,
      active: pathname === "/",
    },
    {
      href: "/poc",
      label: "POC Dashboard",
      icon: Headset,
      active: pathname.startsWith("/poc"),
    },
    {
      href: "/admin",
      label: "Admin Panel",
      icon: ShieldCheck,
      active: pathname.startsWith("/admin"),
    },
    {
      href: "/document-collection",
      label: "Document Collection",
      icon: FolderCheck,
      active: pathname.startsWith("/document-collection"),
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm group-hover:bg-teal-800 transition-colors">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900">
                  LoanGrid
                </span>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200">
                  Call Scheduling
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Home Loan Consultation Scheduler
              </p>
            </div>
          </Link>

          {isDocUploadRoute ? (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <Lock className="h-3.5 w-3.5" />
              <span>Secure Document Upload</span>
            </div>
          ) : (
            <nav className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${
                      item.active
                        ? "bg-white text-teal-800 shadow-sm ring-1 ring-slate-200"
                        : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
