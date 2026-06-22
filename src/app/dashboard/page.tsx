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
  TrendingUp, Wallet
} from 'lucide-react';
import Link from 'next/link';
import { collection, query, limit, orderBy, doc, where, setDoc, getDoc, updateDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { User, Notice, Student, AttendanceRecord, FeePayment } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [activeChildId, setActiveChildId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showManualSync, setShowManualSync] = useState(false);
  
  const isRepairingRef = useRef(false);
  const BASE_FEE = 100;

  useEffect(() => {
    if (!userLoading && !user) {
      router.push('/');
    }
  }, [user, userLoading, router]);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);

  const { data: profileData, loading: profileLoading } = useDoc<User>(profileRef);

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
          const PRIMARY_ADMIN_EMAIL = 'darsuhail2055@gmail.com';
          const isPrimaryAdmin = user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
          await updateDoc(userRef, { role: isPrimaryAdmin ? 'PRIMARY_ADMIN' : 'STUDENT' });
        }
        setRetryCount(prev => prev + 1);
        if (isManual) toast({ title: "Registry Synced", description: "Identity verified successfully." });
      } else {
        const PRIMARY_ADMIN_EMAIL = 'darsuhail2055@gmail.com';
        const isPrimaryAdmin = user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
        
        const repairProfile: User = {
          id: user.uid,
          name: user.displayName || user.email?.split('@')[0] || 'Member',
          email: user.email?.toLowerCase() || '',
          role: (isPrimaryAdmin ? 'PRIMARY_ADMIN' : 'STUDENT') as any,
          status: 'Active',
          studentIds: [],
        };

        await setDoc(userRef, repairProfile, { merge: true });
        
        if (repairProfile.role === 'STUDENT') {
          await setDoc(doc(db, 'students', user.uid), {
            id: user.uid,
            name: repairProfile.name,
            email: repairProfile.email,
            className: 'Grade 1',
            rollNumber: `S-${user.uid.slice(0, 4).toUpperCase()}`,
            gender: 'Male',
            section: 'A',
          }, { merge: true });
        }
        
        setRetryCount(prev => prev + 1);
        toast({ title: "Identity Restored", description: "Profile re-synchronized." });
      }
    } catch (error) {
      toast({ variant: "destructive", title: "Sync Failed", description: "Connection unstable." });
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

  useEffect(() => {
    if (user && !profileData) {
      const timer = setTimeout(() => setShowManualSync(true), 10000);
      return () => clearTimeout(timer);
    } else {
      setShowManualSync(false);
    }
  }, [user, !!profileData]);

  const role = profileData?.role;
  const isStaff = role === 'PRIMARY_ADMIN' || role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);
  const { data: students } = useCollection<Student>(studentsQuery);

  const noticesQuery = useMemoFirebase(() => {
    if (!db || !profileData) return null;
    return query(collection(db, 'notices'), orderBy('date', 'desc'), limit(10));
  }, [db, !!profileData]);
  const { data: notices } = useCollection<Notice>(noticesQuery);

  const childrenQuery = useMemoFirebase(() => {
    if (!db || !isParent || !profileData?.studentIds?.length) return null;
    return query(collection(db, 'students'), where('id', 'in', profileData.studentIds));
  }, [db, isParent, profileData?.studentIds]);
  const { data: children } = useCollection<Student>(childrenQuery);

  const activeId = isStudent ? user?.uid : activeChildId;

  const paymentsQuery = useMemoFirebase(() => {
    if (!db || !profileData) return null;
    if (isStaff) return collection(db, 'payments');
    if (isParent && profileData.studentIds?.length) return query(collection(db, 'payments'), where('studentId', 'in', profileData.studentIds));
    if (isStudent) return query(collection(db, 'payments'), where('studentId', '==', user?.uid));
    return null;
  }, [db, !!profileData, isStaff, isParent, isStudent, user?.uid]);
  const { data: payments } = useCollection<FeePayment>(paymentsQuery);

  const feeStats = useMemo(() => {
    if (!payments) return { collected: 0, pending: 0, paidCount: 0, partialCount: 0, unpaidCount: 0 };
    const collected = payments.reduce((acc, p) => acc + (p.amountPaid || 0), 0);
    
    // Individual logic: Pending = BASE_FEE - Paid per student record
    const pending = payments.reduce((acc, p) => acc + Math.max(0, BASE_FEE - (p.amountPaid || 0)), 0);
    
    const paidCount = payments.filter(p => p.status === 'Paid').length;
    const partialCount = payments.filter(p => p.status === 'Partial').length;
    
    const totalStudentCount = students?.length || 0;
    const unpaidCount = Math.max(0, totalStudentCount - paidCount - partialCount);

    return { collected, pending, paidCount, partialCount, unpaidCount };
  }, [payments, students]);

  const attendanceQuery = useMemoFirebase(() => {
    if (!db || !activeId) return null;
    return query(collection(db, 'attendance'), where('studentId', '==', activeId));
  }, [db, activeId]);
  const { data: rawAttendance } = useCollection<AttendanceRecord>(attendanceQuery);

  useEffect(() => {
    if (children?.length && !activeChildId) setActiveChildId(children[0].id);
  }, [children, activeChildId]);

  if (userLoading || ((profileLoading || isSyncing) && !showManualSync)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black space-y-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <div className="text-center">
          <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">IDENTITY VERIFICATION</p>
          <p className="text-[9px] text-muted-foreground uppercase font-bold tracking-widest mt-2">Institutional Registry Sync...</p>
        </div>
      </div>
    );
  }

  if (!profileData || showManualSync) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Failure</h2>
          <p className="text-[10px] text-muted-foreground uppercase font-bold leading-relaxed tracking-widest">Unable to verify institutional credentials. Re-sync or end session.</p>
          <div className="flex flex-col gap-3 pt-6">
            <Button onClick={() => performRepair(true)} disabled={isSyncing} className="bg-primary text-white h-14 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl">
              {isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}
              Force Identity Restoration
            </Button>
            <Button variant="outline" onClick={() => signOut(auth!)} className="h-14 rounded-2xl border-white/10 text-white font-black uppercase tracking-widest text-[10px]">
              <LogOut className="mr-2" size={16} /> Exit Registry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData}>
      <div className="space-y-10 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Dashboard</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">REAL-TIME REGISTRY MONITORING</p>
          </div>
          <div className="flex gap-3">
            {isStaff && (
              <Button asChild className="bg-primary hover:bg-primary/90 rounded-xl h-12 font-black uppercase text-[10px] tracking-widest shadow-lg shadow-primary/20">
                <Link href="/fees"><Plus className="mr-2" /> Record Payment</Link>
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
          <StatCard title="Total Collected" value={`₹${feeStats.collected}`} label="Actual Received" icon={<TrendingUp />} color="bg-primary" />
          <StatCard title="Actual Pending" value={`₹${Math.max(0, feeStats.pending)}`} label="Institutional Dues" icon={<Wallet />} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
          <StatCard title="Paid Units" value={feeStats.paidCount.toString()} label="Full Compliance" icon={<Users />} color="bg-zinc-900 border border-white/5" iconColor="text-green-500" />
          <StatCard title="Partial Units" value={feeStats.partialCount.toString()} label="Awaiting Settlement" icon={<CreditCard />} color="bg-zinc-900 border border-white/5" iconColor="text-amber-500" />
          <StatCard title="Unpaid Units" value={feeStats.unpaidCount.toString()} label="Zero Record" icon={<ShieldAlert />} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
              <CardHeader className="p-8 border-b border-white/5 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                    <CreditCard className="text-primary" /> Individual Registry
                  </CardTitle>
                </div>
                {isParent && children && children.length > 1 && (
                  <select 
                    className="bg-black border border-primary/20 rounded-xl text-[9px] font-black uppercase px-4 h-10 text-white outline-none"
                    onChange={(e) => setActiveChildId(e.target.value)}
                    value={activeChildId || ''}
                  >
                    {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </CardHeader>
              <CardContent className="p-8">
                <div className="space-y-4">
                  {payments && payments.length > 0 ? payments.slice(0, 5).map((p, i) => (
                    <div key={i} className="flex items-center justify-between p-5 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-all">
                      <div className="flex items-center gap-5">
                        <div className="p-3 bg-black rounded-xl border border-white/10 text-primary">
                          <Wallet size={18} />
                        </div>
                        <div>
                          <p className="font-black text-white uppercase italic text-sm">{p.studentName}</p>
                          <p className="text-[9px] font-bold uppercase text-muted-foreground opacity-60">Month: {p.month} | Actually Paid: ₹{p.amountPaid}</p>
                        </div>
                      </div>
                      <Badge className={cn(
                        "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl",
                        p.status === 'Paid' ? "bg-green-600 shadow-lg shadow-green-600/20" : p.status === 'Unpaid' ? "bg-primary shadow-lg shadow-primary/20" : "bg-amber-600 shadow-lg shadow-amber-600/20"
                      )}>{p.status}</Badge>
                    </div>
                  )) : (
                    <div className="py-20 text-center opacity-20">
                      <CreditCard size={48} className="mx-auto mb-4" />
                      <p className="font-black uppercase text-xs tracking-widest">No Registry Entries</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-8">
            <Card className="border-none bg-primary p-8 rounded-[2.5rem] text-white shadow-2xl relative overflow-hidden group">
               <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform" />
               <CreditCard size={48} className="mb-6 opacity-40" />
               <h3 className="text-2xl font-black uppercase italic tracking-tighter mb-2">Financial Ledger</h3>
               <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 leading-relaxed mb-6">
                 Authorized registry of individual institutional dues.
               </p>
               <Button asChild variant="secondary" className="w-full bg-white text-black font-black uppercase text-[10px] h-14 rounded-2xl shadow-xl">
                 <Link href="/fees">Audit Registry</Link>
               </Button>
            </Card>

            <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl border border-white/5 shadow-2xl">
              <CardHeader className="p-8 border-b border-white/5">
                <CardTitle className="text-lg font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Megaphone className="text-primary" /> Notice Feed
                </CardTitle>
              </CardHeader>
              <CardContent className="p-8 space-y-6">
                {notices?.length ? notices.map((n, i) => (
                  <div key={i} className="pb-6 border-b border-white/5 last:border-0 last:pb-0 hover:translate-x-1 transition-transform cursor-pointer">
                    <p className="font-black text-white uppercase italic text-xs mb-2 leading-tight">{n.title}</p>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">{n.date}</p>
                  </div>
                )) : (
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20 text-center">No Active Broadcasts</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <footer className="pt-12 border-t border-white/5 text-center space-y-4">
           <h3 className="text-lg font-black text-white uppercase italic tracking-tighter">DARESGHA HAQOOQ UD DEEN</h3>
           <div className="flex items-center justify-center gap-3 text-[10px] font-black uppercase tracking-widest text-primary/40">
             <Code2 size={16} />
             <span>Suite v3.0 | Auditor: Dar Suhail Ashraf</span>
           </div>
        </footer>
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
