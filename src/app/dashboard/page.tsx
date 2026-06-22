'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ClipboardCheck,
  RefreshCw, TrendingUp, Wallet, ShieldCheck, Heart, PieChart, Activity, AlertCircle, LogOut
} from 'lucide-react';
import { collection, query, limit, orderBy, doc, where, setDoc, getDoc, updateDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { User, Student, AttendanceRecord, FeePayment } from '@/lib/types';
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
  const [showTimeoutUI, setShowTimeoutUI] = useState(false);
  
  const isRepairingRef = useRef(false);
  const BASE_FEE = 100;
  const todayDate = format(new Date(), 'yyyy-MM-dd');
  const currentMonth = format(new Date(), 'yyyy-MM');

  useEffect(() => {
    const timer = setTimeout(() => {
      if (userLoading || (!profileData && !profileLoading)) setShowTimeoutUI(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, [userLoading]);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  const { data: profileData, loading: profileLoading, error: profileError } = useDoc<User>(profileRef);

  const role = profileData?.role;
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isStaff = isHeadAdmin || isTeacher;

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

  const paymentsMonthQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return query(collection(db, 'payments'), where('month', '==', currentMonth));
  }, [db, isStaff, currentMonth]);
  const { data: monthlyPayments } = useCollection<FeePayment>(paymentsMonthQuery);

  const feeStats = useMemo(() => {
    if (!studentsList) return { collected: 0, pending: 0, paid: 0, partial: 0, unpaid: 0 };
    const paymentMap = new Map();
    monthlyPayments?.forEach(p => paymentMap.set(p.studentId, p));
    let collected = 0; let pending = 0; let paid = 0; let partial = 0; let unpaid = 0;

    studentsList.forEach(student => {
      const payment = paymentMap.get(student.id);
      const amountPaid = payment?.amountPaid || 0;
      const remaining = Math.max(0, BASE_FEE - amountPaid);
      collected += amountPaid; pending += remaining;
      if (remaining === 0) paid++; else if (amountPaid === 0) unpaid++; else partial++;
    });
    return { collected, pending, paid, partial, unpaid };
  }, [monthlyPayments, studentsList]);

  const performRepair = useCallback(() => {
    if (!user || !db || isRepairingRef.current) return;
    isRepairingRef.current = true;
    setIsSyncing(true);
    const userRef = doc(db, 'users', user.uid);
    getDoc(userRef)
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as User;
          if (!data.role) {
            const isPrimary = user.email?.toLowerCase() === 'darsuhail2055@gmail.com';
            return updateDoc(userRef, { role: isPrimary ? 'PRIMARY_ADMIN' : 'STUDENT' });
          }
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
          return setDoc(userRef, repairProfile, { merge: true });
        }
      })
      .then(() => {
        setRetryCount(prev => prev + 1);
        setShowTimeoutUI(false);
        toast({ title: "Registry Synced" });
      })
      .finally(() => {
        setIsSyncing(false);
        isRepairingRef.current = false;
      });
  }, [user, db, toast]);

  if (userLoading || (profileLoading && !showTimeoutUI)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black space-y-8 p-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">IDENTITY HANDSHAKE</p>
      </div>
    );
  }

  if (showTimeoutUI && !profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The institutional registry could not verify your session. This may be due to a missing record or network delay.</p>
          <div className="flex flex-col gap-3 pt-4">
            <Button onClick={performRepair} disabled={isSyncing} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20 transition-all">
              {isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}
              Authorize Identity Restoration
            </Button>
            <Button variant="ghost" className="text-muted-foreground font-black uppercase tracking-widest text-[10px]" onClick={() => signOut(auth!)}>
              <LogOut className="mr-2" size={14} /> Exit Session
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-12 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Oversight</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">REAL-TIME REGISTRY MONITORING</p>
          </div>
        </div>

        <section className="space-y-8">
          <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-4">
            <Activity className="text-primary" /> Attendance Registry Today
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <StatCard title="Total Students" value={attendanceStats.total.toString()} label="Enrollment" icon={<Users />} color="bg-zinc-950/40 border-white/5 shadow-2xl" />
            <StatCard title="Present Today" value={attendanceStats.present.toString()} label="Daily Presence" icon={<ShieldCheck />} color="bg-green-600/10 border-green-600/20 shadow-green-600/5" iconColor="text-green-500" />
            <StatCard title="Absent Today" value={attendanceStats.absent.toString()} label="Missing Units" icon={<ShieldAlert />} color="bg-primary/10 border-primary/20 shadow-primary/5" iconColor="text-primary" />
            <StatCard title="Presence Rate" value={`${attendanceStats.percentage}%`} label="Institutional %" icon={<PieChart />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-amber-500" />
          </div>
        </section>

        {isHeadAdmin && (
          <section className="space-y-8">
            <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-4">
              <ShieldCheck className="text-primary" /> Identity Distribution
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
              <StatCard title="Head Admin" value={roleStats.admins.toString()} label="Authority" icon={<ShieldAlert />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-primary" />
              <StatCard title="Staff Teachers" value={roleStats.teachers.toString()} label="Instructional" icon={<Users />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-blue-500" />
              <StatCard title="Active Scholars" value={roleStats.students.toString()} label="Enrollment" icon={<GraduationCap />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-green-500" />
              <StatCard title="Guardians" value={roleStats.parents.toString()} label="Parents" icon={<Heart />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-pink-500" />
              <StatCard title="Registry Total" value={roleStats.total.toString()} label="System Total" icon={<Users />} color="bg-primary text-white shadow-xl shadow-primary/20" />
            </div>
          </section>
        )}

        <section className="space-y-8">
          <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-4">
            <Wallet className="text-primary" /> Financial Registry {format(new Date(), 'MMMM')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
            <StatCard title="Collected" value={`₹${feeStats.collected}`} label="Actual Received" icon={<TrendingUp />} color="bg-primary text-white shadow-xl shadow-primary/20" />
            <StatCard title="Receivables" value={`₹${feeStats.pending}`} label="Actual Pending" icon={<Wallet />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-primary" />
            <StatCard title="Paid Units" value={feeStats.paid.toString()} label="Compliance" icon={<ShieldCheck />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-green-500" />
            <StatCard title="Partial Units" value={feeStats.partial.toString()} label="Settlements" icon={<RefreshCw />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-amber-500" />
            <StatCard title="Unpaid Units" value={feeStats.unpaid.toString()} label="Zero Record" icon={<ShieldAlert />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-primary" />
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2.5rem] overflow-hidden transition-all hover:scale-[1.02] active:scale-95 duration-300", color)}>
      <CardContent className="p-10">
        <div className="flex justify-between items-start mb-8">
          <div className={cn("p-4 rounded-2xl bg-white/5", iconColor || "text-white shadow-inner")}>
            {icon}
          </div>
          <p className="text-[9px] font-black uppercase tracking-widest opacity-50 italic">{label}</p>
        </div>
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70">{title}</p>
          <p className="text-4xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
