"use client";

import { useState } from "react";

type AvatarSize = "xs" | "sm" | "md" | "lg";

interface UserAvatarProps {
  avatarUrl?: string | null;
  name?: string | null;
  size?: AvatarSize;
  isAdmin?: boolean;
  darkSurface?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: "w-5 h-5 text-[9px]",
  sm: "w-7 h-7 text-[10px]",
  md: "w-9 h-9 text-xs",
  lg: "w-14 h-14 text-base",
};

export function getInitials(name: string | null | undefined): string {
  const clean = (name ?? "").trim();
  if (!clean) return "V";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function UserAvatar({
  avatarUrl,
  name,
  size = "sm",
  isAdmin = false,
  darkSurface = false,
  className = "",
}: UserAvatarProps) {
  const cleanUrl = avatarUrl?.trim() || "";
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(cleanUrl) && failedUrl !== cleanUrl;
  const initials = getInitials(name);

  const fallbackBg = darkSurface
    ? "bg-white/20 text-white border-white/30"
    : isAdmin
      ? "bg-[#0B1C38] text-white border-[#0B1C38]/20"
      : "bg-emerald-100 text-[#0B1C38] border-emerald-200";

  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden border font-extrabold select-none shrink-0 ${SIZE_CLASSES[size]} ${
        showImage ? "bg-slate-100 border-slate-200/90" : fallbackBg
      } ${className}`}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanUrl}
          alt={name ? `Foto de perfil de ${name}` : "Foto de perfil"}
          loading="lazy"
          onError={() => setFailedUrl(cleanUrl)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span aria-hidden="true" className="leading-none tracking-tight">
          {initials}
        </span>
      )}
    </span>
  );
}
