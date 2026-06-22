
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  BookOpen,
  Calendar,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Users,
  Heart,
  ShieldAlert,
  Code2
} from 'lucide-react';
import { Role } from '@/lib/types';
import { useAuth } from '@/firebase';
import { signOut } from 'firebase/auth';
import { Logo } from '../brand/Logo';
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
  { label: 'Students', href: '/students', icon: <Users size={18} />, roles: ['PRIMARY_ADMIN', 'SUB_ADMIN', 'TEACHER'] },
  { label: 'Parents', href: '/parents', icon: <Heart size={18} />, roles: ['PRIMARY_ADMIN', 'SUB_ADMIN', 'TEACHER'] },
  { label: 'Registry Admins', href: '/admins', icon: <ShieldAlert size={18} />, roles: ['PRIMARY_ADMIN'] },
  { label: 'Attendance', href: '/attendance', icon: <ClipboardCheck size={18} />, roles: ['ALL'] },
  { label: 'Homework', href: '/homework', icon: <BookOpen size={18} />, roles: ['PRIMARY_ADMIN', 'SUB_ADMIN', 'TEACHER', 'STUDENT', 'PARENT'] },
  { label: 'Notices', href: '/notices', icon: <Megaphone size={18} />, roles: ['ALL'] },
  { label: 'Academics', href: '/academics', icon: <GraduationCap size={18} />, roles: ['ALL'] },
  { label: 'Timetable', href: '/timetable', icon: <Calendar size={18} />, roles: ['STUDENT', 'TEACHER', 'PRIMARY_ADMIN', 'SUB_ADMIN'] },
];

export function AppSidebar({ role }: { role: Role }) {
  const pathname = usePathname();
  const auth = useAuth();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();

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
    <Sidebar collapsible="icon" className="z-50 border-r border-white/5 bg-zinc-950 shadow-2xl">
      <SidebarHeader className="p-8">
        <Logo size={40} showText={false} className="mx-auto" />
      </SidebarHeader>

      <SidebarContent className="px-4">
        <SidebarMenu className="gap-3">
          {filteredItems.map((item) => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                asChild
                isActive={pathname === item.href}
                tooltip={item.label}
                className={cn(
                  'h-14 rounded-2xl transition-all font-black uppercase tracking-widest text-[10px] px-6',
                  pathname === item.href
                    ? 'bg-primary text-white shadow-xl shadow-primary/30'
                    : 'text-muted-foreground hover:bg-white/5 hover:text-white'
                )}
                onClick={() => setOpenMobile(false)}
              >
                <Link href={item.href} className="flex items-center gap-5">
                  <div className={cn(
                    "transition-colors",
                    pathname === item.href ? "text-white" : "text-muted-foreground group-hover:text-primary"
                  )}>
                    {item.icon}
                  </div>
                  <span>{item.label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarContent>

      <SidebarFooter className="p-8 border-t border-white/5 space-y-8">
        <div className="px-4 py-5 bg-white/5 rounded-3xl text-center group-data-[collapsible=icon]:hidden border border-white/5 backdrop-blur-sm shadow-xl space-y-4">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-60">ZAKIR HUSSAIN SHAH</p>
            <p className="text-[10px] font-black text-primary mt-1.5 uppercase tracking-wider italic">HAQOOQ UD DEEN</p>
          </div>
          <div className="pt-3 border-t border-white/5 flex flex-col items-center gap-1.5 text-primary/40">
            <Code2 size={16} />
            <p className="text-[8px] font-black uppercase tracking-[0.2em]">Dar Suhail Ashraf</p>
          </div>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={handleLogout}
              className="h-14 rounded-2xl text-muted-foreground hover:text-primary gap-5 font-black uppercase tracking-widest text-[10px] transition-colors hover:bg-white/5"
              tooltip="Sign Out"
            >
              <LogOut size={18} />
              <span>Sign Out</span>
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
  const router = useRouter();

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
    <nav className="fixed bottom-0 left-0 right-0 bg-zinc-950/90 backdrop-blur-3xl border-t border-white/5 flex justify-around md:hidden z-50 h-24 pb-safe shadow-[0_-10px_40px_rgba(0,0,0,0.8)] px-2">
      {filteredItems.map((item) => (
        <Link key={item.href} href={item.href} className="flex flex-col items-center justify-center gap-1.5 px-4 group">
          <div
            className={cn(
              'p-2.5 rounded-2xl transition-all duration-300',
              pathname === item.href 
                ? 'text-primary bg-primary/10 scale-110 shadow-lg shadow-primary/10' 
                : 'text-muted-foreground group-hover:text-white'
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
            {item.label}
          </span>
        </Link>
      ))}
      <button onClick={handleLogout} className="flex flex-col items-center justify-center gap-1.5 px-4 group">
        <div className="p-2.5 rounded-2xl text-muted-foreground group-hover:text-primary transition-all duration-300">
          <LogOut size={18} />
        </div>
        <span className="text-[9px] font-black uppercase tracking-tight text-muted-foreground">Exit</span>
      </button>
    </nav>
  );
}
