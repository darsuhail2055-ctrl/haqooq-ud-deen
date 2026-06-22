'use client';

import React, { useEffect, useState } from 'react';
import { Logo } from './Logo';
import { cn } from '@/lib/utils';
import { Code2, ShieldCheck } from 'lucide-react';

export function SplashScreen() {
  const [isVisible, setIsVisible] = useState(true);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    // Definite timeout to ensure splash screen is removed even if initialization is slow
    const timer = setTimeout(() => {
      setIsVisible(false);
    }, 2500);

    return () => clearTimeout(timer);
  }, []);

  if (!isMounted || !isVisible) return null;

  return (
    <div className={cn(
      "fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black transition-opacity duration-700",
      !isVisible && "opacity-0 pointer-events-none"
    )}>
      <div className="animate-in fade-in zoom-in duration-1000 flex flex-col items-center text-center px-6">
        <Logo size={120} showText={false} className="mb-8" />
        <h1 className="text-4xl md:text-5xl font-black text-white tracking-tighter mb-4 uppercase italic leading-none text-center">
          DARESGHA HAQOOQ UD DEEN
        </h1>
        <div className="space-y-2 mb-12">
          <p className="text-[11px] font-black uppercase tracking-[0.5em] text-primary">
            MANAGEMENT SYSTEM
          </p>
          <div className="h-px w-24 bg-primary/40 mx-auto my-3" />
        </div>
        
        <div className="mt-8 flex flex-col items-center gap-3">
           <div className="flex flex-col items-center gap-1">
             <Code2 size={20} className="text-primary/60 animate-pulse" />
             <p className="text-[10px] font-black uppercase tracking-[0.4em] text-primary/80">Developed by Dar Suhail Ashraf</p>
           </div>
           <div className="flex flex-col items-center gap-1 mt-2">
             <ShieldCheck size={18} className="text-primary/40" />
             <p className="text-[10px] font-black uppercase tracking-[0.4em] text-primary/60">Managed by Zakir Hussain Shah</p>
           </div>
        </div>

        <div className="mt-16 w-64 h-1.5 bg-white/5 rounded-full overflow-hidden relative shadow-[0_0_15px_rgba(0,0,0,1)]">
          <div className="absolute h-full bg-primary animate-[loading_2s_ease-in-out_infinite] shadow-[0_0_15px_rgba(255,0,0,0.5)]" />
        </div>
      </div>

      <style jsx global>{`
        @keyframes loading {
          0% { left: -100%; width: 50%; }
          100% { left: 100%; width: 50%; }
        }
      `}</style>
    </div>
  );
}
