'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface LogoProps {
  className?: string;
  showText?: boolean;
  creditClassName?: string;
  size?: number;
}

export function Logo({ className, showText = true, creditClassName, size = 48 }: LogoProps) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          viewBox="0 0 100 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full drop-shadow-[0_0_15px_rgba(255,0,0,0.3)]"
        >
          {/* Shield Base */}
          <path
            d="M50 5L15 20V45C15 65 30 85 50 95C70 85 85 65 85 45V20L50 5Z"
            fill="currentColor"
            className="text-primary"
          />
          {/* Open Book */}
          <path
            d="M30 42C30 40 32 38 34 38H50V56H34C31 56 30 54 30 52V42Z"
            fill="white"
          />
          <path
            d="M70 42C70 40 68 38 66 38H50V56H66C69 56 70 54 70 52V42Z"
            fill="white"
            fillOpacity="0.85"
          />
          {/* Central Knowledge Icon */}
          <circle cx="50" cy="34" r="5" fill="white" />
        </svg>
      </div>
      
      {showText && (
        <div className="flex flex-col">
          <span className="font-black text-2xl tracking-tighter leading-none text-white uppercase italic">
            HAQOOQ UD <span className="text-primary">DEEN</span>
          </span>
          <span className={cn("text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground mt-1.5 opacity-60", creditClassName)}>
            DARESGHA INSTITUTION
          </span>
        </div>
      )}
    </div>
  );
}
