'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { AlertCircle, RefreshCcw, Home } from 'lucide-react';
import Link from 'next/link';

/**
 * Global Error Boundary for Next.js 15 App Router.
 * Provides a hardened, user-friendly recovery screen for production stability.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log the error for production monitoring
    console.error('PROD_RUNTIME_FAILURE:', {
      message: error.message,
      digest: error.digest,
      stack: error.stack,
    });
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-black p-6">
      <div className="max-w-md w-full text-center space-y-10 animate-in fade-in zoom-in duration-500">
        <div className="relative mx-auto w-24 h-24">
          <div className="absolute inset-0 bg-primary/20 rounded-full animate-pulse"></div>
          <div className="relative z-10 w-full h-full bg-primary/10 text-primary rounded-[2rem] border border-primary/20 flex items-center justify-center">
            <AlertCircle size={48} />
          </div>
        </div>
        
        <div className="space-y-4">
          <h1 className="text-4xl font-black italic uppercase tracking-tighter text-white">Registry Collision</h1>
          <p className="text-muted-foreground text-[10px] font-bold uppercase tracking-widest leading-relaxed">
            The institutional suite encountered a critical runtime failure. 
            All data remains secure. Authorize session restoration to continue.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <Button onClick={() => reset()} className="w-full bg-primary text-white font-black h-14 rounded-2xl shadow-xl shadow-primary/20 uppercase tracking-widest text-[11px] hover:bg-primary/90 transition-all">
            <RefreshCcw size={18} className="mr-2" />
            Restore Institutional Session
          </Button>
          <Button variant="ghost" className="w-full h-14 font-black uppercase text-[10px] tracking-widest text-muted-foreground" asChild>
            <Link href="/dashboard">
              <Home size={18} className="mr-2" />
              Return to Cockpit
            </Link>
          </Button>
        </div>

        <div className="pt-8 text-[8px] text-muted-foreground/30 font-black uppercase tracking-[0.4em]">
          Trace: {error.digest || 'Internal Registry Error'}
        </div>
      </div>
    </div>
  );
}