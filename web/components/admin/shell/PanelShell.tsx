"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { SessionUser } from "@/lib/admin/types";
import { MobileBottomNav } from "./MobileBottomNav";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

const PanelUserContext = createContext<SessionUser | null>(null);

export function usePanelUser() {
  return useContext(PanelUserContext);
}

export function PanelShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    setSidebarCollapsed(window.localStorage.getItem("mm_sidebar_collapsed") === "true");
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem("mm_sidebar_collapsed", String(next));
      return next;
    });
  };

  return (
    <PanelUserContext.Provider value={user}>
      <div className="min-h-screen bg-[#F2EFEA] font-sans text-[#251C17]">
        <div
          className={`fixed inset-y-0 left-0 z-40 hidden transition-[width] duration-200 lg:block ${
            sidebarCollapsed ? "w-[72px]" : "w-[224px]"
          }`}
        >
          <Sidebar user={user} collapsed={sidebarCollapsed} onToggleCollapsed={toggleSidebar} />
        </div>

        <div
          className={`min-h-screen transition-[padding] duration-200 ${
            sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-[224px]"
          }`}
        >
          <Topbar user={user} />
          <main className="mx-auto w-full max-w-[1540px] px-4 pb-28 pt-3 sm:px-6 sm:pt-5 lg:pb-12 xl:px-10 xl:pt-8">
            {children}
          </main>
          <MobileBottomNav role={user.role} />
        </div>
      </div>
    </PanelUserContext.Provider>
  );
}
