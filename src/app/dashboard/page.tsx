'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ShieldCheck, Heart, PieChart, Activity, RefreshCw, Wallet, 
  Mail, Calendar, Megaphone, Clock, TrendingUp, ChevronRight, Plus, Link as LinkIcon
} from 'lucide-react';
import { collection, query, doc, where, setDoc, getDoc, limit, orderBy, getDocs, writeBatch } from 'firebase/firestore';
import { User, Student, AttendanceRecord, FeePayment, Notice } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import Link from 'next/link';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [retryCount, setRetryCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showTimeoutUI, setShowTimeoutUI] = useState(false);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [linkRollId, setLinkRollId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  
  const isRepairingRef = useRef(false);
  const todayDate = format(new Date(), 'yyyy-MM-dd');
  const currentMonth = format(new Date(), 'yyyy-MM');

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileRef);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (userLoading || profileLoading || (!profileData && !profileLoading)) {
        setShowTimeoutUI(true);
      }
    }, 10000);
    return () => clearTimeout(timer);
  }, [userLoading, profileLoading, !!profileData]);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const role = profileData?.role;
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';
  const isStaff = isHeadAdmin || isTeacher;

  // --- STAFF QUERIES ---
  const studentsCountQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);
  const { data: studentsList } = useCollection<Student>(studentsCountQuery);

  const attendanceTodayQuery = useMemoFirebase(() => {
    if (!db || !isStaff || !todayDate) return null;
    return query(collection(db, 'attendance'), where('date', '==', todayDate));
  }, [db, isStaff, todayDate]);
  const { data: todayAttendance } = useCollection<AttendanceRecord>(attendanceTodayQuery);

  const monthPaymentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff || !currentMonth) return null;
    return query(collection(db, 'payments'), where('month', '==', currentMonth));
  }, [db, isStaff, currentMonth]);
  const { data: monthPayments } = useCollection<FeePayment>(monthPaymentsQuery);

  // --- STUDENT / PARENT QUERIES ---
  const personalAttendanceQuery = useMemoFirebase(() => {
    if (!db || !isStudent || !user?.uid) return null;
    return query(collection(db, 'attendance'), where('studentId', '==', user?.uid), orderBy('date', 'desc'), limit(20));
  }, [db, isStudent, user?.uid]);
  const { data: studentAttendance } = useCollection<AttendanceRecord>(personalAttendanceQuery);

  const parentChildrenQuery = useMemoFirebase(() => {
    if (!db || !isParent || !profileData?.studentIds?.length) return null;
    return query(collection(db, 'students'), where('id', 'in', profileData.studentIds));
  }, [db, isParent, profileData?.studentIds]);
  const { data: childrenList } = useCollection<Student>(parentChildrenQuery);

  // --- GLOBAL NOTICES ---
  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  const financialStats = useMemo(() => {
    const stats = { today: 0, monthPaid: 0, monthPending: 0, paidCount: 0, unpaidCount: 0 };
    if (!studentsList) return stats;
    const BASE_FEE = 100;
    const paymentMap = new Map();
    monthPayments?.forEach(p => paymentMap.set(p.studentId, p));
    studentsList.forEach(student => {
      const p = paymentMap.get(student.id);
      const paid = p?.amountPaid || 0;
      const expected = p?.amountExpected || BASE_FEE;
      const pending = Math.max(0, expected - paid);
      stats.monthPaid += paid;
      stats.monthPending += pending;
      if (p?.datePaid === todayDate) stats.today += p.amountPaid || 0;
      if (p?.status === 'Paid' || (p && paid >= expected)) stats.paidCount++;
      else stats.unpaidCount++;
    });
    return stats;
  }, [studentsList, monthPayments, todayDate]);

  const detailedAttendanceStats = useMemo(() => {
    if (!studentsList) return null;
    const stats = { total: studentsList.length, present: 0, absent: 0, late: 0, boys: { total: 0, present: 0, absent: 0, late: 0 }, girls: { total: 0, present: 0, absent: 0, late: 0 } };
    studentsList.forEach(s => {
      if (s.gender === 'Male') stats.boys.total++;
      else if (s.gender === 'Female') stats.girls.total++;
    });
    todayAttendance?.forEach(a => {
      if (a.status === 'Present') {
        stats.present++;
        if (a.gender === 'Male') stats.boys.present++; else if (a.gender === 'Female') stats.girls.present++;
      } else if (a.status === 'Absent') {
        stats.absent++;
        if (a.gender === 'Male') stats.boys.absent++; else if (a.gender === 'Female') stats.girls.absent++;
      } else if (a.status === 'Late') {
        stats.late++;
        if (a.gender === 'Male') stats.boys.late++; else if (a.gender === 'Female') stats.girls.late++;
      }
    });
    return stats;
  }, [studentsList, todayAttendance]);

  const performRepair = useCallback(() => {
    if (!user || !db || isRepairingRef.current) return;
    isRepairingRef.current = true;
    setIsSyncing(true);
    const userRef = doc(db, 'users', user.uid);
    getDoc(userRef).then((snap) => {
      if (!snap.exists()) {
        const isPrimary = user.email?.toLowerCase() === 'darsuhail2055@gmail.com';
        const now = new Date().toISOString();
        const repairProfile: User = { id: user.uid, name: user.displayName || user.email?.split('@')[0] || 'Member', email: user.email?.toLowerCase() || '', role: (isPrimary ? 'PRIMARY_ADMIN' : 'STUDENT') as any, status: 'Active', studentIds: [], createdAt: now, updatedAt: now };
        return setDoc(userRef, repairProfile, { merge: true });
      }
    }).then(() => {
      setRetryCount(prev => prev + 1);
      setShowTimeoutUI(false);
      toast({ title: "Identity Registry Re-Synced" });
    }).finally(() => {
      setIsSyncing(false);
      isRepairingRef.current = false;
    });
  }, [user, db, toast]);

  const handleLinkStudent = async () => {
    if (!db || !user || !linkRollId || !profileData) return;
    setIsLinking(true);
    try {
      const q = query(collection(db, 'students'), where('rollNumber', '==', linkRollId.toUpperCase()));
      const snap = await getDocs(q);
      if (snap.empty) {
        toast({ variant: "destructive", title: "Scholar Not Found", description: "Verify the Roll ID registry." });
        return;
      }

      const student = snap.docs[0].data() as Student;
      if (profileData.studentIds?.includes(student.id)) {
        toast({ title: "Linkage Exists", description: "Identity already associated with your registry." });
        return;
      }

      const batch = writeBatch(db);
      const parentRef = doc(db, 'users', user.uid);
      const studentRef = doc(db, 'students', student.id);
      
      const newStudentIds = [...(profileData.studentIds || []), student.id];
      batch.update(parentRef, { studentIds: newStudentIds });
      batch.update(studentRef, { parentId: user.uid });
      
      await batch.commit();
      
      toast({ title: "Identity Synchronized", description: `${student.name} linked to your account.` });
      setLinkRollId('');
      setIsLinkDialogOpen(false);
    } catch (e) {
      toast({ variant: "destructive", title: "Handshake Failed", description: "Could not link scholar." });
    } finally {
      setIsLinking(false);
    }
  };

  if (userLoading || (profileLoading && !showTimeoutUI)) {
    return <div className="flex flex-col items-center justify-center h-screen bg-black space-y-8 p-6"><Loader2 className="animate-spin text-primary" size={64} /><p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">Establishing Identity Handshake...</p></div>;
  }

  if (showTimeoutUI && !profileData) {
    return <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8"><ShieldAlert className="text-primary animate-pulse" size={80} /><div className="space-y-4 max-w-sm"><h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2><p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">Identity registry verification failed. Temporal sync required.</p><Button onClick={performRepair} disabled={isSyncing} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">{isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}Authorize Identity Restoration</Button></div></div>;
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-10 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl md:text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Cockpit</h1>
            <div className="flex items-center gap-3 text-primary text-[10px] font-black uppercase tracking-widest"><Clock size={14} /> {format(new Date(), 'EEEE, MMMM do yyyy')}</div>
          </div>
          
          {isParent && (
            <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
              <DialogTrigger asChild>
                <Button className="bg-primary text-white h-14 px-8 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20 hover:bg-primary/90 transition-all">
                  <Plus size={18} className="mr-2" /> Link New Scholar
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                <DialogHeader className="pb-4">
                  <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Associate Scholar Identity</DialogTitle>
                  <DialogDescription className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Enter the unique Roll ID of your ward to establish a secure link.</DialogDescription>
                </DialogHeader>
                <div className="space-y-6 py-6">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Scholar Roll ID</Label>
                    <Input 
                      placeholder="e.g. S-1234" 
                      className="h-14 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase text-lg tracking-widest"
                      value={linkRollId}
                      onChange={(e) => setLinkRollId(e.target.value)}
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white">Abort</Button>
                  <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-14 px-10 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
                    {isLinking ? <Loader2 className="animate-spin mr-2" /> : <LinkIcon size={16} className="mr-2" />}
                    Confirm Linkage
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>

        {isStaff && (
          <section className="space-y-12">
            <div className="space-y-8">
              <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-primary" /> Daily Presence Logs</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                <Card className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-8 shadow-2xl backdrop-blur-3xl border border-white/5">
                  <div className="flex items-center justify-between mb-8"><div className="flex items-center gap-4"><div className="p-3 bg-primary/10 rounded-xl text-primary"><Users size={24} /></div><p className="text-[10px] font-black uppercase tracking-widest text-white/50 italic">Overall Registry</p></div></div>
                  <div className="grid grid-cols-2 gap-8"><div><p className="text-[9px] font-black uppercase text-muted-foreground mb-2 italic">Total Enrolled</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.total}</p></div><div><p className="text-[9px] font-black uppercase text-green-500 mb-2 italic">Present Today</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.present}</p></div></div>
                  <div className="mt-8 pt-6 border-t border-white/5 grid grid-cols-2 gap-4"><div><p className="text-[8px] font-black uppercase text-primary italic">Absent</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.absent}</p></div><div><p className="text-[8px] font-black uppercase text-amber-500 italic">Late</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.late}</p></div></div>
                </Card>
                <Card className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-8 shadow-2xl backdrop-blur-3xl border border-white/5">
                  <div className="flex items-center justify-between mb-8"><div className="flex items-center gap-4"><div className="p-3 bg-blue-600/10 rounded-xl text-blue-500"><GraduationCap size={24} /></div><p className="text-[10px] font-black uppercase tracking-widest text-white/50 italic">Boys Registry</p></div></div>
                  <div className="grid grid-cols-2 gap-8"><div><p className="text-[9px] font-black uppercase text-muted-foreground mb-2 italic">Total Boys</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.boys.total}</p></div><div><p className="text-[9px] font-black uppercase text-green-500 mb-2 italic">Present</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.boys.present}</p></div></div>
                  <div className="mt-8 pt-6 border-t border-white/5 grid grid-cols-2 gap-4"><div><p className="text-[8px] font-black uppercase text-primary italic">Absent</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.boys.absent}</p></div><div><p className="text-[8px] font-black uppercase text-amber-500 italic">Late</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.boys.late}</p></div></div>
                </Card>
                <Card className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-8 shadow-2xl backdrop-blur-3xl border border-white/5">
                  <div className="flex items-center justify-between mb-8"><div className="flex items-center gap-4"><div className="p-3 bg-pink-600/10 rounded-xl text-pink-500"><Heart size={24} /></div><p className="text-[10px] font-black uppercase tracking-widest text-white/50 italic">Girls Registry</p></div></div>
                  <div className="grid grid-cols-2 gap-8"><div><p className="text-[9px] font-black uppercase text-muted-foreground mb-2 italic">Total Girls</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.girls.total}</p></div><div><p className="text-[9px] font-black uppercase text-green-500 mb-2 italic">Present</p><p className="text-3xl font-black text-white italic">{detailedAttendanceStats?.girls.present}</p></div></div>
                  <div className="mt-8 pt-6 border-t border-white/5 grid grid-cols-2 gap-4"><div><p className="text-[8px] font-black uppercase text-primary italic">Absent</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.girls.absent}</p></div><div><p className="text-[8px] font-black uppercase text-amber-500 italic">Late</p><p className="text-xl font-black text-white italic">{detailedAttendanceStats?.girls.late}</p></div></div>
                </Card>
              </div>
            </div>
            <div className="space-y-8">
              <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Wallet className="text-primary" /> Financial Registry Monitoring</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard title="This Month's Collection" value={`₹${financialStats.monthPaid}`} label={currentMonth} icon={<Wallet />} color="bg-primary text-white shadow-xl shadow-primary/20" />
                <StatCard title="Total Pending" value={`₹${financialStats.monthPending}`} label="Outstanding" icon={<TrendingUp />} color="bg-zinc-950/40 border-white/5" iconColor="text-primary" />
                <StatCard title="Today's Collection" value={`₹${financialStats.today}`} label={todayDate} icon={<TrendingUp />} color="bg-green-600/10 border-green-600/20" iconColor="text-green-500" />
                <StatCard title="Settled Scholars" value={financialStats.paidCount.toString()} label="Monthly Compliance" icon={<ShieldCheck />} color="bg-zinc-950/40 border-white/5" iconColor="text-green-500" />
              </div>
            </div>
          </section>
        )}

        {isStudent && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
             <div className="lg:col-span-2 space-y-8">
               <section className="space-y-6">
                 <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-primary" /> Personal Registry Snapshot</h2>
                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <StatCard title="Integrity Rate" value={`${studentAttendance?.length ? Math.round((studentAttendance.filter(a => a.status === 'Present').length / studentAttendance.length) * 100) : 0}%`} label="Personal History" icon={<PieChart />} color="bg-zinc-950/40 border-white/5" iconColor="text-green-500" />
                    <StatCard title="Admission Date" value={profileData?.createdAt ? format(new Date(profileData.createdAt), 'MMM yyyy') : 'N/A'} label="Identity Registry" icon={<Calendar />} color="bg-zinc-950/40 border-white/5" iconColor="text-primary" />
                 </div>
               </section>
             </div>
          </div>
        )}

        {isParent && (
          <div className="grid grid-cols-1 gap-12">
            <section className="space-y-8">
              <h2 className="text-2xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                <Heart className="text-primary" /> Linked Scholar Network
              </h2>
              {childrenList?.length ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {childrenList.map((child) => (
                    <Card key={child.id} className="bg-zinc-950/40 border-white/5 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl border border-white/5 group hover:border-primary/20 transition-all">
                       <div className="p-8 border-b border-white/5 bg-white/2 flex items-center gap-6">
                          <div className="w-16 h-16 rounded-[1.5rem] bg-primary/10 flex items-center justify-center text-primary font-black uppercase text-xl italic border border-primary/20 group-hover:scale-110 transition-transform">
                            {child.name?.[0] || 'S'}
                          </div>
                          <div className="flex-1">
                            <h3 className="text-xl font-black text-white uppercase italic">{child.name}</h3>
                            <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest opacity-50">{child.className} • Roll: {child.rollNumber}</p>
                          </div>
                       </div>
                       <div className="p-8 space-y-8">
                          <div className="grid grid-cols-2 gap-4">
                            <div className="p-6 bg-white/5 rounded-2xl">
                               <p className="text-[8px] font-black uppercase text-primary mb-2 italic">Presence Registry</p>
                               <Button asChild variant="link" className="p-0 h-auto font-black text-lg text-white uppercase hover:text-primary gap-2">
                                  <Link href={`/attendance?id=${child.id}`}>View Logs <ChevronRight size={14} /></Link>
                               </Button>
                            </div>
                            <div className="p-6 bg-white/5 rounded-2xl">
                               <p className="text-[8px] font-black uppercase text-primary mb-2 italic">Financial Settlement</p>
                               <Button asChild variant="link" className="p-0 h-auto font-black text-lg text-white uppercase hover:text-primary gap-2">
                                  <Link href={`/fees?id=${child.id}`}>View Ledger <ChevronRight size={14} /></Link>
                               </Button>
                            </div>
                          </div>
                          <div className="flex gap-4">
                             <Button asChild className="flex-1 h-14 bg-white/5 text-white border-white/10 border rounded-2xl font-black uppercase tracking-widest text-[9px] hover:bg-white/10">
                                <Link href="/notices">Broadcasts</Link>
                             </Button>
                             <Button asChild className="flex-1 h-14 bg-primary text-white rounded-2xl font-black uppercase tracking-widest text-[9px] shadow-lg shadow-primary/20">
                                <Link href="/profile">Identity Profile</Link>
                             </Button>
                          </div>
                       </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="py-24 text-center bg-white/2 rounded-[4rem] border-2 border-dashed border-white/5">
                  <ShieldAlert className="mx-auto text-white/5 mb-6" size={100} />
                  <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20 italic">No linked scholar registries found. Use the "Link New Scholar" button to associate your wards.</p>
                </div>
              )}
            </section>
          </div>
        )}

        <section className="space-y-6">
          <div className="flex items-center justify-between"><h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Megaphone className="text-primary" /> Recent Institutional Broadcasts</h2><Link href="/notices" className="text-[10px] font-black uppercase text-primary hover:underline tracking-widest">View Archives</Link></div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {recentNotices?.map(notice => (
              <Card key={notice.id} className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-6 hover:bg-white/5 transition-colors cursor-pointer group backdrop-blur-3xl border border-white/5">
                <div className="flex justify-between items-start mb-4"><Badge className="bg-primary/10 text-primary border-primary/20 text-[8px] uppercase font-black px-3 py-1 rounded-xl">Broadcast</Badge><span className="text-[9px] font-black text-muted-foreground uppercase opacity-40">{format(new Date(notice.timestamp), 'MMM d, HH:mm')}</span></div>
                <h3 className="font-black text-white uppercase italic text-lg mb-2 group-hover:text-primary transition-colors">{notice.title}</h3>
                <p className="text-[11px] text-muted-foreground font-medium line-clamp-2 leading-relaxed">{notice.content}</p>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all hover:scale-[1.02] duration-300 backdrop-blur-3xl border border-white/5", color)}>
      <CardContent className="p-6 md:p-8">
        <div className="flex justify-between items-start mb-6"><div className={cn("p-3 rounded-xl bg-white/5", iconColor || "text-white")}>{icon}</div><p className="text-[8px] font-black uppercase tracking-widest opacity-50 italic">{label}</p></div>
        <div className="space-y-1"><p className="text-[9px] font-black uppercase tracking-widest opacity-70 italic">{title}</p><p className="text-3xl font-black italic tracking-tighter leading-none">{value}</p></div>
      </CardContent>
    </Card>
  );
}
