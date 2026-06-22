'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  Users, Calendar, GraduationCap, Loader2, 
  ShieldAlert, ClipboardCheck,
  Megaphone, Plus, RefreshCw,
  Code2, CreditCard, LogOut, 
  TrendingUp, Wallet, ShieldCheck, Heart, PieChart, Activity
} from 'lucide-react';
import Link from 'next/link';
import { collection, query, limit, orderBy, doc, where, setDoc, getDoc, updateDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { User, Notice, Student, AttendanceRecord, FeePayment } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [retryCount, setRetryCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  
  const isRepairingRef = useRef(false);
  const BASE_FEE = 100;
  const todayDate = format(new Date(), 'yyyy-MM-dd');
  const currentMonth = format(new Date(), 'yyyy-MM');

  useEffect(() => {
    if (!userLoading && !user) {
      router.push('/');
    }
  }, [user, userLoading, router]);

  // Profile Management
  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileRef);

  const role = profileData?.role;
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isStaff = isHeadAdmin || isTeacher;

  // 1. User Role Stats (Head Admin Only)
  const usersQuery = useMemoFirebase(() => {
    if (!db || !isHeadAdmin) return null;
    return collection(db, 'users');
  }, [db, isHeadAdmin]);
  const { data: allUsers } = useCollection<User>(usersQuery);

  const roleStats = useMemo(() => {
    if (!allUsers) return { total: 0, teachers: 0, students: 0, parents: 0, admins: 0 };
    return allUsers.reduce((acc, u) => {
      acc.total++;
      if (u.role === 'TEACHER') acc.teachers++;
      if (u.role === 'STUDENT') acc.students++;
      if (u.role === 'PARENT') acc.parents++;
      if (u.role === 'PRIMARY_ADMIN') acc.admins++;
      return acc;
    }, { total: 0, teachers: 0, students: 0, parents: 0, admins: 0 });
  }, [allUsers]);

  // 2. Attendance Stats
  const studentsCountQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);
  const { data: studentsList } = useCollection<Student>(studentsCountQuery);

  const attendanceTodayQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return query(collection(db, 'attendance'), where('date', '==', todayDate));
  }, [db, isStaff, todayDate]);
  const { data: todayAttendance } = useCollection<AttendanceRecord>(attendanceTodayQuery);

  const attendanceStats = useMemo(() => {
    const total = studentsList?.length || 0;
    const present = todayAttendance?.filter(a => a.status === 'Present').length || 0;
    const absent = todayAttendance?.filter(a => a.status === 'Absent').length || 0;
    const percentage = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, absent, percentage };
  }, [studentsList, todayAttendance]);

  // 3. Fee Stats - Hardened Calculation Logic
  const paymentsMonthQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return query(collection(db, 'payments'), where('month', '==', currentMonth));
  }, [db, isStaff, currentMonth]);
  const { data: monthlyPayments } = useCollection<FeePayment>(paymentsMonthQuery);

  const feeStats = useMemo(() => {
    if (!studentsList) return { collected: 0, pending: 0, paid: 0, partial: 0, unpaid: 0 };
    
    // Create a map of existing payments for O(1) lookup
    const paymentMap = new Map();
    monthlyPayments?.forEach(p => paymentMap.set(p.studentId, p));

    let collected = 0;
    let pending = 0;
    let paid = 0;
    let partial = 0;
    let unpaid = 0;

    // Iterate through EVERY student to ensure accurate pending calculation
    studentsList.forEach(student => {
      const payment = paymentMap.get(student.id);
      const amountPaid = payment?.amountPaid || 0;
      const remaining = Math.max(0, BASE_FEE - amountPaid);
      
      collected += amountPaid;
      pending += remaining;

      if (remaining === 0) paid++;
      else if (amountPaid === 0) unpaid++;
      else partial++;
    });

    return { collected, pending, paid, partial, unpaid };
  }, [monthlyPayments, studentsList]);

  // Notices
  const noticesQuery = useMemoFirebase(() => {
    if (!db || !profileData) return null;
    return query(collection(db, 'notices'), orderBy('date', 'desc'), limit(5));
  }, [db, !!profileData]);
  const { data: notices } = useCollection<Notice>(noticesQuery);

  // Sync / Repair logic
  const performRepair = useCallback(async (isManual = false) => {
    if (!user || !db || isRepairingRef.current) return;
    isRepairingRef.current = true;
    setIsSyncing(true);
    try {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as User;
        if (!data.role) {
          const isPrimary = user.email?.toLowerCase() === 'darsuhail2055@gmail.com';
          await updateDoc(userRef, { role: isPrimary ? 'PRIMARY_ADMIN' : 'STUDENT' });
        }
        setRetryCount(prev => prev + 1);
        if (isManual) toast({ title: "Registry Synced", description: "Identity handshake successful." });
      } else {
        const isPrimary = user.email?.toLowerCase() === 'darsuhail2055@gmail.com';
        const repairProfile: User = {
          id: user.uid,
          name: user.displayName || user.email?.split('@')[0] || 'Member',
          email: user.email?.toLowerCase() || '',
          role: (isPrimary ? 'PRIMARY_ADMIN' : 'STUDENT') as any,
          status: 'Active',
          studentIds: [],
        };
        await setDoc(userRef, repairProfile, { merge: true });
        setRetryCount(prev => prev + 1);
      }
    } catch (error) {
      toast({ variant: "destructive", title: "Sync Failed" });
    } finally {
      setIsSyncing(false);
      isRepairingRef.current = false;
    }
  }, [user, db, toast]);

  useEffect(() => {
    if (user && !profileLoading && !profileData && !isRepairingRef.current) {
      const timer = setTimeout(() => performRepair(), 5000);
      return () => clearTimeout(timer);
    }
  }, [user, profileLoading, !!profileData, performRepair]);

  if (userLoading || (profileLoading && !profileData)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black space-y-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <div className="text-center">
          <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">IDENTITY VERIFICATION</p>
        </div>
      </div>
    );
  }

  if (!profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Failure</h2>
          <div className="flex flex-col gap-3">
            <Button onClick={() => performRepair(true)} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
              Force Identity Restoration
            </Button>
            <Button variant="ghost" className="text-muted-foreground font-black uppercase tracking-widest text-[10px]" onClick={() => signOut(auth!)}>
              <LogOut className="mr-2" size={14} /> Exit Registry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData}>
      <div className="space-y-12 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Oversight</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">REAL-TIME REGISTRY MONITORING</p>
          </div>
          <div className="flex gap-3">
            {isHeadAdmin && (
              <Button asChild className="bg-primary hover:bg-primary/90 rounded-xl h-12 font-black uppercase text-[10px] tracking-widest shadow-lg shadow-primary/20">
                <Link href="/fees"><Plus className="mr-2" /> Record Payment</Link>
              </Button>
            )}
          </div>
        </div>

        {/* 1. Attendance Intelligence */}
        <section className="space-y-6">
          <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
            <Activity className="text-primary" /> Attendance Registry
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <StatCard title="Total Students" value={attendanceStats.total.toString()} label="Enrollment" icon={<Users />} color="bg-zinc-900 border border-white/5" />
            <StatCard title="Present Today" value={attendanceStats.present.toString()} label="Daily Presence" icon={<ShieldCheck />} color="bg-green-600/10 border border-green-600/20" iconColor="text-green-500" />
            <StatCard title="Absent Today" value={attendanceStats.absent.toString()} label="Missing Units" icon={<ShieldAlert />} color="bg-primary/10 border border-primary/20" iconColor="text-primary" />
            <StatCard title="Institutional %" value={`${attendanceStats.percentage}%`} label="Presence Rate" icon={<PieChart />} color="bg-zinc-900 border border-white/5" iconColor="text-amber-500" />
          </div>
        </section>

        {/* 2. User Role Distribution (Head Admin Only) */}
        {isHeadAdmin && (
          <section className="space-y-6">
            <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
              <Users className="text-primary" /> Institutional Roles
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
              <StatCard title="Total Users" value={roleStats.total.toString()} label="System Total" icon={<Users />} color="bg-zinc-900 border border-white/5" />
              <StatCard title="Head Admins" value={roleStats.admins.toString()} label="Authority" icon={<ShieldAlert />} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
              <StatCard title="Teachers" value={roleStats.teachers.toString()} label="Staff" icon={<Users />} color="bg-zinc-900 border border-white/5" iconColor="text-blue-500" />
              <StatCard title="Students" value={roleStats.students.toString()} label="Scholars" icon={<GraduationCap />} color="bg-zinc-900 border border-white/5" iconColor="text-green-500" />
              <StatCard title="Parents" value={roleStats.parents.toString()} label="Guardians" icon={<Heart />} color="bg-zinc-900 border border-white/5" iconColor="text-pink-500" />
            </div>
          </section>
        )}

        {/* 3. Financial Intelligence - Using Real Collected vs Real Pending */}
        <section className="space-y-6">
          <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
            <CreditCard className="text-primary" /> Financial Registry
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
            <StatCard title="Collected" value={`₹${feeStats.collected}`} label="Actual Received" icon={<TrendingUp />} color="bg-primary shadow-lg shadow-primary/20" />
            <StatCard title="Actual Pending" value={`₹${feeStats.pending}`} label="Receivables" icon={<Wallet />} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
            <StatCard title="Paid Units" value={feeStats.paid.toString()} label="Compliance" icon={<ShieldCheck />} color="bg-zinc-900 border border-white/5" iconColor="text-green-500" />
            <StatCard title="Partial Units" value={feeStats.partial.toString()} label="Settlements" icon={<RefreshCw />} color="bg-zinc-900 border border-white/5" iconColor="text-amber-500" />
            <StatCard title="Unpaid Units" value={feeStats.unpaid.toString()} label="Zero Record" icon={<ShieldAlert />} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
           <Card className="lg:col-span-2 border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
              <CardHeader className="p-8 border-b border-white/5">
                <CardTitle className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Megaphone className="text-primary" /> Notice Feed
                </CardTitle>
              </CardHeader>
              <CardContent className="p-8">
                <div className="space-y-6">
                  {notices?.length ? notices.map((n, i) => (
                    <div key={i} className="pb-6 border-b border-white/5 last:border-0 last:pb-0 group cursor-pointer">
                      <p className="font-black text-white uppercase italic text-sm mb-1.5 group-hover:text-primary transition-colors">{n.title}</p>
                      <div className="flex items-center gap-3 text-[9px] font-bold text-muted-foreground uppercase tracking-widest">
                        <span className="flex items-center gap-1.5"><Calendar size={12} className="text-primary" /> {n.date}</span>
                        <span className="px-2 py-0.5 bg-white/5 rounded-lg">Official Broadcast</span>
                      </div>
                    </div>
                  )) : (
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20 text-center py-12">No Active Broadcasts</p>
                  )}
                </div>
              </CardContent>
           </Card>

           <div className="space-y-8">
             <Card className="border-none bg-primary p-8 rounded-[2.5rem] text-white shadow-2xl relative overflow-hidden group">
                <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform" />
                <ClipboardCheck size={48} className="mb-6 opacity-40" />
                <h3 className="text-2xl font-black uppercase italic tracking-tighter mb-2">Registry Command</h3>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 leading-relaxed mb-6">
                  Manage daily attendance and institutional records from the command center.
                </p>
                <Button asChild variant="secondary" className="w-full bg-white text-black font-black uppercase text-[10px] h-14 rounded-2xl shadow-xl">
                  <Link href="/attendance">Enter Registry</Link>
                </Button>
             </Card>

             <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden p-8">
                <div className="flex flex-col items-center text-center space-y-4">
                  <h3 className="text-lg font-black text-white uppercase italic tracking-tighter">Institutional Suite</h3>
                  <div className="flex items-center gap-3 text-primary/40">
                    <Code2 size={20} />
                    <span className="text-[9px] font-black uppercase tracking-[0.2em]">v3.0 | Dar Suhail Ashraf</span>
                  </div>
                </div>
             </Card>
           </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all hover:scale-[1.02] shadow-2xl", color)}>
      <CardContent className="p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-4 rounded-2xl bg-white/10", iconColor || "text-white")}>
            {icon}
          </div>
          <p className="text-[9px] font-black uppercase tracking-widest opacity-60 italic">{label}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70 text-white">{title}</p>
          <p className="text-4xl font-black italic tracking-tighter text-white">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}