"use client";

import {
  CommunityChatIcon,
  ShieldRankSvgIcon,
} from "@/components/icons/VillaIcons";

export type AppTab = "mapas" | "chat" | "noticias" | "beneficios" | "admin";

interface BottomNavProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  isAdmin?: boolean;
  adminPendingCount?: number;
}

export function BottomNav({
  activeTab,
  onChangeTab,
  isAdmin = false,
  adminPendingCount = 0,
}: BottomNavProps) {
  const items: {
    id: AppTab;
    label: string;
    badge?: number;
    icon: (active: boolean) => React.ReactNode;
  }[] = [
    {
      id: "mapas",
      label: "MapasConecta",
      icon: (active) => (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={active ? 2.2 : 1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-5 h-5"
        >
          <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      ),
    },
    {
      id: "chat",
      label: "VeciConecta",
      icon: (active) => (
        <CommunityChatIcon
          className="w-5 h-5"
          strokeWidth={active ? 2.2 : 1.9}
        />
      ),
    },
    {
      id: "noticias",
      label: "VillaNoticias",
      icon: (active) => (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={active ? 2.2 : 1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-5 h-5"
        >
          <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
          <path d="M18 14h-8" />
          <path d="M15 18h-5" />
          <path d="M10 6h8v4h-8V6Z" />
        </svg>
      ),
    },
    {
      id: "beneficios",
      label: "Beneficios",
      icon: (active) => (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={active ? 2.2 : 1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="w-5 h-5"
        >
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M12 8v13" />
          <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
          <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
        </svg>
      ),
    },
    ...(isAdmin
      ? [
          {
            id: "admin" as const,
            label: "Solicitudes",
            badge: adminPendingCount,
            icon: (active: boolean) => (
              <ShieldRankSvgIcon
                className="w-5 h-5"
                strokeWidth={active ? 2.2 : 1.9}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-2px_14px_rgba(11,28,56,0.06)] safe-bottom"
    >
      <div
        className={`max-w-lg mx-auto grid h-16 px-1 ${
          isAdmin ? "grid-cols-5" : "grid-cols-4"
        }`}
      >
        {items.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 rounded-xl mx-0.5 my-1.5 transition cursor-pointer ${
                active
                  ? "text-[#12855F] bg-[#18A878]/10 font-bold"
                  : "text-slate-500 hover:text-[#0B1C38] font-medium"
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[#18A878]" />
              )}
              <div className="relative">
                {item.icon(active)}
                {typeof item.badge === "number" && item.badge > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-black leading-none flex items-center justify-center border-[1.5px] border-white"
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] sm:text-[11px] leading-none tracking-tight truncate max-w-full px-0.5">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
