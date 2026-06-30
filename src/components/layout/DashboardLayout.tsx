'use client';

import { AppSidebar, MobileNav } from './Navbar';
import { User, Notice } from '@/lib/types';
import { Bell, Search, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy, limit } from 'firebase/firestore';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { UserAvatar } from '@/components/ui/user-avatar';

interface DashboardLayoutProps {
  children: React.ReactNode;
  user: User;
}

function Header({ user, notificationCount }: { user: User; notificationCount: number }) {
  return (
    <header className="sticky top-0 z-40 bg-background/60 backdrop-blur-2xl border-b border-white/5 h-24 flex items-center justify-between px-6 md:px-12">
      <div className="flex items-center gap-6">
        <SidebarTrigger className="text-white hover:bg-white/10 rounded-2xl h-11 w-11 flex items-center justify-center border border-white/5" />
        <div className="flex-1 max-w-md hidden lg:block">
          <div className="relative group">
            <Search
              className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors"
              size={18}
            />
            <Input
              placeholder="Institutional search..."
              className="pl-12 bg-white/5 border-white/5 h-12 focus-visible:ring-1 focus-visible:ring-primary focus-visible:bg-black transition-all rounded-2xl font-bold w-80 text-sm text-white placeholder:text-muted-foreground/30"
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 md:gap-10">
        <Link href="/notices">
          <Button
            variant="ghost"
            size="icon"
            className="relative hover:bg-primary/10 transition-all rounded-2xl h-12 w-12 group border border-transparent hover:border-primary/20"
          >
            <Bell size={22} className="text-muted-foreground group-hover:text-primary transition-colors" />
            {notificationCount > 0 && (
              <span className="absolute -top-1 -right-1 w-6 h-6 bg-primary text-[10px] text-white rounded-full border-2 border-background flex items-center justify-center font-black shadow-xl shadow-primary/40 animate-pulse">
                {notificationCount > 9 ? '9+' : notificationCount}
              </span>
            )}
          </Button>
        </Link>

        <div className="h-10 w-px bg-white/10 mx-2 hidden sm:block"></div>

        <Link
          href="/profile"
          className="flex items-center gap-4 hover:bg-white/5 p-1.5 rounded-2xl transition-all border border-transparent hover:border-white/10 group"
        >
          <div className="text-right hidden sm:block">
            <p className="text-[12px] font-black leading-none tracking-tight text-white uppercase italic group-hover:text-primary transition-colors">
              {user?.name?.split(' ')[0] || 'Member'}
            </p>
            <p className="text-[9px] text-primary mt-1.5 uppercase tracking-widest font-black opacity-60">
              {user?.role?.replace('_', ' ')}
            </p>
          </div>
          <UserAvatar 
            src={user?.avatar} 
            name={user?.name} 
            role={user?.role} 
            gender={user?.gender} 
            size="md"
            className="ring-2 ring-transparent group-hover:ring-primary/20 transition-all"
          />
        </Link>
      </div>
    </header>
  );
}

export function DashboardLayout({ children, user }: DashboardLayoutProps) {
  const db = useFirestore();

  const noticesQuery = useMemoFirebase(() => {
    if (!db || !user?.id) return null;
    return query(collection(db, 'notices'), orderBy('date', 'desc'), limit(10));
  }, [db, user?.id]);

  const { data: notices } = useCollection<Notice>(noticesQuery);
  const notificationCount = notices?.length || 0;

  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen bg-black">
        <Loader2 className="animate-spin text-primary" size={48} />
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="min-h-screen bg-black flex w-full text-white font-body selection:bg-primary/20">
        <AppSidebar role={user.role} />
        
        <div className="flex-1 flex flex-col min-w-0">
          <Header user={user} notificationCount={notificationCount} />
          
          <main className="p-6 md:p-12 flex-1 animate-in fade-in duration-700 pb-32 md:pb-12 scroll-smooth">
            <div className="max-w-[1600px] mx-auto">
              {children}
            </div>
          </main>
          
          <MobileNav role={user.role} />
        </div>
      </div>
    </SidebarProvider>
  );
}
