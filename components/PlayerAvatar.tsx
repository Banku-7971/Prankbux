"use client";

import { useEffect, useState } from "react";

type PlayerAvatarProps = {
  name: string;
  src?: string | null;
  className?: string;
};

const BACKGROUNDS = ["#354b53", "#51475e", "#3e5360", "#57504b", "#3e5550"];
const SHIRTS = ["#9cf0bc", "#baa6ff", "#9ac9fb", "#f2c993", "#e59bb4"];

export default function PlayerAvatar({ name, src, className = "" }: PlayerAvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [src]);

  const hash = Array.from(name).reduce((value, character) => value + character.charCodeAt(0), 0);
  const background = BACKGROUNDS[hash % BACKGROUNDS.length];
  const shirt = SHIRTS[hash % SHIRTS.length];
  const gradientId = `avatar-gradient-${hash}`;

  return (
    <div className={`player-avatar ${className}`}>
      {src && !imageFailed ? (
        // The URL is returned by Roblox's public thumbnail API and checked against Roblox CDN hosts.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`${name}'s Roblox avatar`} onError={() => setImageFailed(true)} />
      ) : (
        <svg viewBox="0 0 120 120" role="img" aria-label={`Illustrated preview avatar for ${name}`}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={background} />
              <stop offset="1" stopColor="#22272e" />
            </linearGradient>
          </defs>
          <rect width="120" height="120" fill={`url(#${gradientId})`} />
          <circle cx="100" cy="24" r="29" fill="#ffffff" opacity=".055" />
          <circle cx="17" cy="95" r="35" fill="#ffffff" opacity=".045" />
          <path d="M17 120c1-28 19-42 43-42s42 14 43 42" fill={shirt} />
          <path d="M37 88c7-8 15-10 23-10s16 2 23 10l-7 32H44z" fill="#ffffff" opacity=".13" />
          <rect x="52" y="68" width="16" height="18" rx="6" fill="#dcad8e" />
          <rect x="34" y="29" width="52" height="51" rx="17" fill="#f4c6a3" />
          <path d="M34 49c-4-24 9-34 27-34 18 0 29 12 25 35-3-7-6-13-9-15-12 6-25 8-42 7z" fill="#2b2630" />
          <path d="M35 39c3-16 15-23 27-23 10 0 18 4 22 15-11-4-27-2-49 8z" fill="#38303b" />
          <circle cx="49" cy="56" r="2.3" fill="#3c3030" />
          <circle cx="71" cy="56" r="2.3" fill="#3c3030" />
          <path d="M54 68c4 3 9 3 13 0" fill="none" stroke="#9d6259" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
}
