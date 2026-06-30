
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  LogOut,
  Megaphone,
  Users,
  Heart,
  ShieldAlert,
  ClipboardCheck,
  CreditCard,
  Code2,
  Bell
} from 'lucide-react';
import { Role, NotificationRecord } from '@/lib/types';
import { useAuth, useFirestore, useCollection, useUser, useMemoFirebase } from '@/firebase';
import { signOut } from 'firebase/auth';
import { Logo } from '../brand/Logo';
import { collection, query, where } from 'firebase/firestore';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  roles: (Role | 'ALL')[];
}

const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard size={18} />, roles: ['ALL'] },
  { label: 'Students', href: '/students', icon: <Users size={18} />, roles: ['PRIMARY_ADMIN', 'TEACHER'] },
  { label: 'Parents', href: '/parents', icon: <Heart size={18} />, roles: ['PRIMARY_ADMIN', 'TEACHER'] },
  { label: 'Attendance', href: '/attendance', icon: <ClipboardCheck size={18} />, roles: ['ALL'] },
  { label: 'Fees & Ledger', href: '/fees', icon: <CreditCard size={18} />, roles: ['ALL'] },
  { label: 'Broadcasts', href: '/notices', icon: <Megaphone size={18} />, roles: ['ALL'] },
  { label: 'Alerts', href: '/notifications', icon: <Bell size={18} />, roles: ['ALL'] },
  { label: 'Security Center', href: '/admins', icon: <ShieldAlert size={18} />, roles: ['PRIMARY_ADMIN'] },
];

export function AppSidebar({ role }: { role: Role }) {
  const pathname = usePathname();
  const auth = useAuth();
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();

  const notifQuery = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return query(collection(db, 'notifications'), where('recipientId', '==', user.uid), where('isRead', '==', false));
  }, [db, user?.uid]);
  const { data: unreadNotifs } = useCollection<NotificationRecord>(notifQuery);
  const unreadCount = unreadNotifs?.length || 0;

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
      router.push('/');
    }
  };

  const filteredItems = navItems.filter(
    (item) => item.roles.includes('ALL') || (role && item.roles.includes(role))
  );

  return (
    <Sidebar collapsible="icon" className="z-50 border-r border-white/5 bg-zinc-950">
      <SidebarHeader className="p-8">
        <Logo size={40} showText={false} className="mx-auto" />
      </SidebarHeader>

      <SidebarContent className="px-4 custom-scrollbar">
        <SidebarMenu className="gap-2">
          {filteredItems.map((item) => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                asChild
                isActive={pathname === item.href}
                tooltip={item.label}
                className={cn(
                  'h-14 rounded-2xl transition-all font-black uppercase tracking-widest text-[10px] px-6 relative',
                  pathname === item.href
                    ? 'bg-primary text-white shadow-2xl shadow-primary/40'
                    : 'text-muted-foreground hover:bg-white/5 hover:text-white'
                )}
                onClick={() => setOpenMobile(false)}
              >
                <Link href={item.href} className="flex items-center gap-5">
                  <div className={cn(
                    "transition-colors",
                    pathname === item.href ? "text-white" : "text-muted-foreground"
                  )}>
                    {item.icon}
                  </div>
                  <span>{item.label}</span>
                  {item.href === '/notifications' && unreadCount > 0 && (
                    <span className="absolute right-4 w-5 h-5 bg-primary text-white text-[8px] flex items-center justify-center rounded-full font-black animate-pulse">
                      {unreadCount}
                    </span>
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarContent>

      <SidebarFooter className="p-8 border-t border-white/5 space-y-6">
        <div className="flex flex-col gap-3 group-data-[collapsible=icon]:hidden">
          <div className="flex items-center gap-3 text-primary/40">
            <Code2 size={14} />
            <p className="text-[7px] font-black uppercase tracking-[0.2em]">v3.5 Production Suite</p>
          </div>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={handleLogout}
              className="h-14 rounded-2xl text-muted-foreground hover:text-primary gap-5 font-black uppercase tracking-widest text-[10px] transition-colors"
              tooltip="Sign Out"
            >
              <LogOut size={18} />
              <span>Exit Session</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

export function MobileNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const auth = useAuth();
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();

  const notifQuery = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return query(collection(db, 'notifications'), where('recipientId', '==', user.uid), where('isRead', '==', false));
  }, [db, user?.uid]);
  const { data: unreadNotifs } = useCollection<NotificationRecord>(notifQuery);
  const unreadCount = unreadNotifs?.length || 0;

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
      router.push('/');
    }
  };

  const filteredItems = navItems
    .filter((item) => item.roles.includes('ALL') || (role && item.roles.includes(role)))
    .slice(0, 4);

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-black/90 backdrop-blur-3xl border-t border-white/5 flex justify-around md:hidden z-50 h-24 pb-safe px-4 shadow-2xl">
      {filteredItems.map((item) => (
        <Link key={item.href} href={item.href} className="flex flex-col items-center justify-center gap-1.5 px-4 relative">
          <div
            className={cn(
              'p-2.5 rounded-2xl transition-all duration-300',
              pathname === item.href 
                ? 'text-white bg-primary scale-110 shadow-xl shadow-primary/30' 
                : 'text-muted-foreground'
            )}
          >
            {item.icon}
          </div>
          <span
            className={cn(
              'text-[9px] font-black uppercase tracking-tight transition-colors',
              pathname === item.href ? 'text-primary' : 'text-muted-foreground'
            )}
          >
            {item.label.split(' ')[0]}
          </span>
          {item.href === '/notifications' && unreadCount > 0 && (
            <span className="absolute top-2 right-2 w-4 h-4 bg-primary text-white text-[7px] flex items-center justify-center rounded-full font-black">
              {unreadCount}
            </span>
          )}
        </Link>
      ))}
      <button onClick={handleLogout} className="flex flex-col items-center justify-center gap-1.5 px-4">
        <div className="p-2.5 rounded-2xl text-muted-foreground">
          <LogOut size={18} />
        </div>
        <span className="text-[9px] font-black uppercase tracking-tight text-muted-foreground">Exit</span>
      </button>
    </nav>
  );
}
