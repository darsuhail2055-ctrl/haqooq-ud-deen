'use client';

import { AppSidebar, MobileNav } from './Navbar';
import { User, Notice, Role } from '@/lib/types';
import { Bell, Search, UserCircle, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy, limit } from 'firebase/firestore';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';

interface DashboardLayoutProps {
  children: React.ReactNode;
  user: User;
}

const getDefaultAvatar = (role: Role, gender?: string | null) => {
  if (role === 'STUDENT') {
    return gender === 'Female' 
      ? 'https://picsum.photos/seed/student-girl-hq/200/200' 
      : 'https://picsum.photos/seed/student-boy-hq/200/200';
  }
  if (role === 'TEACHER') return 'https://picsum.photos/seed/teacher-hq/200/200';
  if (role === 'PARENT') return 'https://picsum.photos/seed/parent-hq/200/200';
  return 'https://picsum.photos/seed/admin-hq/200/200';
};

function Header({ user, notificationCount }: { user: User; notificationCount: number }) {
  const avatarUrl = user?.avatar || getDefaultAvatar(user?.role, user?.gender);

  return (
    <header className="sticky top-0 z-40 bg-background/60 backdrop-blur-2xl border-b border-white/5 h-20 flex items-center justify-between px-4 md:px-12 selection:bg-primary/30">
      <div className="flex items-center gap-4">
        <SidebarTrigger className="text-white hover:bg-white/10 rounded-xl" />
        <div className="flex-1 max-w-md hidden lg:block">
          <div className="relative group">
            <Search
              className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors"
              size={18}
            />
            <Input
              placeholder="System search..."
              className="pl-12 bg-white/5 border-white/5 h-12 focus-visible:ring-1 focus-visible:ring-primary focus-visible:bg-black transition-all rounded-2xl font-bold w-72 text-sm text-white placeholder:text-muted-foreground/50"
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 md:gap-8">
        <Link href="/notices">
          <Button
            variant="ghost"
            size="icon"
            className="relative hover:bg-primary/10 transition-all rounded-2xl h-11 w-11 group"
          >
            <Bell size={20} className="text-muted-foreground group-hover:text-primary transition-colors" />
            {notificationCount > 0 && (
              <span className="absolute top-1 right-1 w-5 h-5 bg-primary text-[10px] text-white rounded-full border-2 border-background flex items-center justify-center font-black animate-in zoom-in shadow-lg shadow-primary/40">
                {notificationCount > 9 ? '9+' : notificationCount}
              </span>
            )}
          </Button>
        </Link>

        <div className="h-8 w-px bg-white/10 mx-1 hidden sm:block"></div>

        <Link
          href="/profile"
          className="flex items-center gap-3 hover:bg-white/5 p-1.5 rounded-2xl transition-all border border-transparent hover:border-white/10"
        >
          <div className="text-right hidden sm:block">
            <p className="text-xs font-black leading-none tracking-tight text-white uppercase italic">
              {user?.name?.split(' ')[0] || 'Member'}
            </p>
            <p className="text-[8px] text-primary mt-1 uppercase tracking-widest font-black opacity-90">
              {user?.role?.replace('_', ' ')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-white/5 flex items-center justify-center overflow-hidden border border-white/10 shadow-2xl transition-transform hover:scale-105 active:scale-95 group">
            <img 
              src={avatarUrl} 
              alt={user?.name} 
              className="w-full h-full object-cover" 
              onError={(e) => {
                (e.target as HTMLImageElement).src = getDefaultAvatar(user?.role, user?.gender);
              }}
              data-ai-hint="professional profile"
            />
          </div>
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
      <div className="min-h-screen bg-black flex w-full text-white font-body">
        <AppSidebar role={user.role} />
        
        <div className="flex-1 flex flex-col min-w-0">
          <Header user={user} notificationCount={notificationCount} />
          
          <main className="p-4 md:p-12 flex-1 animate-in fade-in duration-700 slide-in-from-bottom-2 pb-28 md:pb-12 scroll-smooth">
            {children}
          </main>
          
          <MobileNav role={user.role} />
        </div>
      </div>
    </SidebarProvider>
  );
}