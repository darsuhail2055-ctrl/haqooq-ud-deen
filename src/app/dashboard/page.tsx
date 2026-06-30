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
  Mail, Calendar, Megaphone, Clock, TrendingUp, Bell, Plus, Link as LinkIcon
} from 'lucide-react';
import { collection, query, doc, where, setDoc, getDoc, limit, orderBy, getDocs, writeBatch } from 'firebase/firestore';
import { User, Student, AttendanceRecord, FeePayment, Notice, NotificationRecord } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import Link from 'next/link';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { useFCM } from '@/hooks/use-fcm';
import { UserAvatar } from '@/components/ui/user-avatar';

/**
 * Institutional Dashboard Cockpit
 * 
 * Provides a unified, role-based oversight for HAQOOQ UD DEEN.
 * Handles demographic analytics, real-time presence monitoring, and financial settlement summaries.
 */
export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const { fcmToken } = useFCM();
  
  const [retryCount, setRetryCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showTimeoutUI, setShowTimeoutUI] = useState(false);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [linkRollId, setLinkRollId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  
  const isRepairingRef = useRef(false);
  const todayDate = format(new Date(), 'yyyy-MM-dd');
  const currentMonth = format(new Date(), 'yyyy-MM');

  // Authoritative Profile Handshake
  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileRef);

  // Connectivity Watchdog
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

  // Unified Population Query (Role-Sensitive)
  const registryQuery = useMemoFirebase(() => {
    if (!db || !profileData) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent && profileData.studentIds?.length) {
      return query(studentsRef, where('id', 'in', profileData.studentIds));
    }
    if (isStudent) return query(studentsRef, where('id', '==', user?.uid));
    return null;
  }, [db, isStaff, isParent, isStudent, profileData?.studentIds, user?.uid]);
  
  const { data: registryList, loading: registryLoading } = useCollection<Student>(registryQuery);

  // Unified Presence Query
  const presenceQuery = useMemoFirebase(() => {
    if (!db || !profileData || !todayDate) return null;
    const attRef = collection(db, 'attendance');
    if (isStaff) return query(attRef, where('date', '==', todayDate));
    if (isParent && profileData.studentIds?.length) {
      return query(attRef, where('date', '==', todayDate), where('studentId', 'in', profileData.studentIds));
    }
    if (isStudent) return query(attRef, where('date', '==', todayDate), where('studentId', '==', user?.uid));
    return null;
  }, [db, isStaff, isParent, isStudent, todayDate, profileData?.studentIds, user?.uid]);
  
  const { data: presenceList } = useCollection<AttendanceRecord>(presenceQuery);

  // Unified Financial Query
  const financeQuery = useMemoFirebase(() => {
    if (!db || !profileData || !currentMonth) return null;
    const payRef = collection(db, 'payments');
    if (isStaff) return query(payRef, where('month', '==', currentMonth));
    if (isParent && profileData.studentIds?.length) {
      return query(payRef, where('month', '==', currentMonth), where('studentId', 'in', profileData.studentIds));
    }
    if (isStudent) return query(payRef, where('month', '==', currentMonth), where('studentId', '==', user?.uid));
    return null;
  }, [db, isStaff, isParent, isStudent, currentMonth, profileData?.studentIds, user?.uid]);
  
  const { data: financeList } = useCollection<FeePayment>(financeQuery);

  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  const notificationsQuery = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return query(collection(db, 'notifications'), where('recipientId', '==', user.uid), orderBy('timestamp', 'desc'), limit(10));
  }, [db, user?.uid]);
  const { data: notifications } = useCollection<NotificationRecord>(notificationsQuery);

  // Computed Statistics (Role-Agnostic Engine)
  const financialStats = useMemo(() => {
    const stats = { totalTarget: 0, collected: 0, pending: 0, paidCount: 0, unpaidCount: 0 };
    if (!registryList) return stats;
    const BASE_FEE = 100;
    const paymentMap = new Map();
    financeList?.forEach(p => paymentMap.set(p.studentId, p));
    
    registryList.forEach(student => {
      const p = paymentMap.get(student.id);
      const paid = p?.amountPaid || 0;
      const expected = p?.amountExpected || BASE_FEE;
      stats.totalTarget += expected;
      stats.collected += paid;
      stats.pending += Math.max(0, expected - paid);
      if (p?.status === 'Paid' || paid >= expected) stats.paidCount++;
      else stats.unpaidCount++;
    });
    return stats;
  }, [registryList, financeList]);

  const presenceStats = useMemo(() => {
    const stats = { total: 0, present: 0, absent: 0, late: 0, boys: { total: 0, present: 0 }, girls: { total: 0, present: 0 } };
    if (!registryList) return stats;
    stats.total = registryList.length;
    registryList.forEach(s => {
      if (s.gender === 'Male') stats.boys.total++; else if (s.gender === 'Female') stats.girls.total++;
    });
    presenceList?.forEach(a => {
      if (a.status === 'Present') {
        stats.present++;
        if (a.gender === 'Male') stats.boys.present++; else if (a.gender === 'Female') stats.girls.present++;
      } else if (a.status === 'Absent') stats.absent++;
      else if (a.status === 'Late') stats.late++;
    });
    return stats;
  }, [registryList, presenceList]);

  // Identity Restoration Logic
  const performRepair = useCallback(() => {
    if (!user || !db || isRepairingRef.current) return;
    isRepairingRef.current = true;
    setIsSyncing(true);
    const userRef = doc(db, 'users', user.uid);
    getDoc(userRef).then((snap) => {
      if (!snap.exists()) {
        const isPrimary = user.email?.toLowerCase() === 'darsuhail2055@gmail.com';
        const now = new Date().toISOString();
        const repairProfile: User = { 
          id: user.uid, 
          name: user.displayName || user.email?.split('@')[0] || 'Member', 
          email: user.email?.toLowerCase() || '', 
          role: (isPrimary ? 'PRIMARY_ADMIN' : 'STUDENT') as any, 
          status: 'Active', 
          studentIds: [], 
          createdAt: now, 
          updatedAt: now 
        };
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

  // Parent Self-Linkage Action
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
        toast({ title: "Linkage Exists", description: "Identity already associated." });
        return;
      }
      const batch = writeBatch(db);
      const parentRef = doc(db, 'users', user.uid);
      const studentRef = doc(db, 'students', student.id);
      const newStudentIds = [...(profileData.studentIds || []), student.id];
      batch.update(parentRef, { studentIds: newStudentIds });
      batch.update(studentRef, { parentId: user.uid });
      await batch.commit();
      toast({ title: "Identity Synchronized", description: `${student.name} linked successfully.` });
      setLinkRollId('');
      setIsLinkDialogOpen(false);
    } catch (e) {
      toast({ variant: "destructive", title: "Handshake Failed" });
    } finally {
      setIsLinking(false);
    }
  };

  if (userLoading || (profileLoading && !showTimeoutUI)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black space-y-8 p-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">Establishing Identity Handshake...</p>
      </div>
    );
  }

  if (showTimeoutUI && !profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">
            Institutional connectivity is restricted. Authorize registry repair to restore session.
          </p>
          <Button onClick={performRepair} disabled={isSyncing} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
            {isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}
            Authorize Identity Restoration
          </Button>
        </div>
      </div>
    );
  }

  // Parent Empty Linkage Guard
  if (isParent && (!profileData?.studentIds || profileData.studentIds.length === 0)) {
    return (
      <DashboardLayout user={profileData as User}>
        <div className="flex flex-col items-center justify-center py-32 text-center space-y-8 animate-in fade-in zoom-in duration-700">
           <div className="relative">
              <ShieldAlert className="text-primary/10" size={120} />
              <LinkIcon className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-primary" size={40} />
           </div>
           <div className="space-y-3 max-w-md">
             <h2 className="text-3xl font-black uppercase italic tracking-tighter text-white">No Linked Scholars</h2>
             <p className="text-xs font-bold uppercase text-muted-foreground tracking-widest leading-relaxed">
               Your guardian profile is verified, but no student identities have been associated with your registry.
             </p>
           </div>
           <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
              <DialogTrigger asChild>
                <Button className="bg-primary text-white h-16 px-12 rounded-2xl font-black uppercase text-[11px] tracking-widest shadow-2xl shadow-primary/20 hover:scale-105 transition-all">
                  <Plus size={20} className="mr-2" /> Associate Scholar Identity
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                <DialogHeader className="pb-4">
                  <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-white">Associate Scholar Identity</DialogTitle>
                </DialogHeader>
                <div className="space-y-6 py-6">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Scholar Roll ID</Label>
                    <Input 
                      placeholder="e.g. S-1234" 
                      className="h-14 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase text-lg tracking-widest focus:border-primary" 
                      value={linkRollId} 
                      onChange={(e) => setLinkRollId(e.target.value)} 
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white h-14">Abort</Button>
                  <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-14 px-10 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">Link Scholar</Button>
                </DialogFooter>
              </DialogContent>
           </Dialog>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-10 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl md:text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Cockpit</h1>
            <div className="flex items-center gap-3 text-primary text-[10px] font-black uppercase tracking-widest">
              <Clock size={14} /> {format(new Date(), 'EEEE, MMMM do yyyy')}
            </div>
          </div>
          
          {isParent && (
            <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
              <DialogTrigger asChild>
                <Button className="bg-primary text-white h-14 px-8 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
                  <Plus size={18} className="mr-2" /> Link New Scholar
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                <DialogHeader className="pb-4">
                  <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Associate Scholar Identity</DialogTitle>
                </DialogHeader>
                <div className="space-y-6 py-6">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Scholar Roll ID</Label>
                    <Input 
                      placeholder="e.g. S-1234" 
                      className="h-14 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase text-lg tracking-widest focus:border-primary" 
                      value={linkRollId} 
                      onChange={(e) => setLinkRollId(e.target.value)} 
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white h-14">Abort</Button>
                  <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-14 px-10 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">Link Scholar</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>

        {/* Dynamic Analytics Layer */}
        <section className="space-y-12 animate-in slide-in-from-bottom-4 duration-700">
           <div className="space-y-8">
              <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-primary" /> Institutional Registry Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard 
                  title={isParent ? "Children Enrolled" : isStudent ? "Registry Status" : "Total Population"} 
                  value={presenceStats.total.toString()} 
                  label="Registry Count" 
                  icon={<Users />} 
                  color="bg-zinc-950/40 border-white/5" 
                  iconColor="text-primary" 
                />
                <StatCard 
                  title="Today's Presence" 
                  value={`${presenceStats.present}/${presenceStats.total}`} 
                  label={todayDate} 
                  icon={<ShieldCheck />} 
                  color="bg-green-600/10 border-green-600/20" 
                  iconColor="text-green-500" 
                />
                <StatCard 
                  title="Financial Settlement" 
                  value={`₹${financialStats.collected}`} 
                  label={currentMonth} 
                  icon={<Wallet />} 
                  color="bg-primary text-white shadow-xl shadow-primary/20" 
                />
                <StatCard 
                  title="Pending Amount" 
                  value={`₹${financialStats.pending}`} 
                  label="Institutional Balance" 
                  icon={<TrendingUp />} 
                  color="bg-zinc-950/40 border-white/5" 
                  iconColor="text-destructive" 
                />
              </div>
           </div>
        </section>

        {/* Multi-Scholar Detail Grid (Guardians Only) */}
        {isParent && registryList && registryList.length > 0 && (
          <section className="space-y-8 animate-in slide-in-from-bottom-4 delay-100 duration-700">
             <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><GraduationCap className="text-primary" /> Scholar Network Details</h2>
             <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {registryList.map(scholar => {
                  const attToday = presenceList?.find(a => a.studentId === scholar.id);
                  const payMonth = financeList?.find(p => p.studentId === scholar.id);
                  return (
                    <Card key={scholar.id} className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-8 shadow-2xl backdrop-blur-3xl border transition-all hover:border-primary/30">
                       <div className="flex items-center gap-6 mb-8">
                          <UserAvatar src={scholar.avatar} name={scholar.name} role="STUDENT" gender={scholar.gender} size="lg" className="ring-2 ring-primary/20" />
                          <div>
                             <h3 className="text-2xl font-black text-white uppercase italic tracking-tighter">{scholar.name}</h3>
                             <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Roll ID: {scholar.rollNumber} • {scholar.className}</p>
                          </div>
                       </div>
                       <div className="grid grid-cols-2 gap-4">
                          <div className="bg-white/5 rounded-2xl p-4 space-y-1">
                             <p className="text-[8px] font-black uppercase text-muted-foreground">Today's Status</p>
                             <Badge className={cn(
                               "font-black uppercase text-[9px] px-3 py-1 rounded-lg",
                               attToday?.status === 'Present' ? "bg-green-600" : attToday?.status === 'Absent' ? "bg-primary" : "bg-zinc-800"
                             )}>
                                {attToday?.status || "Awaiting Entry"}
                             </Badge>
                          </div>
                          <div className="bg-white/5 rounded-2xl p-4 space-y-1">
                             <p className="text-[8px] font-black uppercase text-muted-foreground">Fee Settlement</p>
                             <Badge variant="outline" className={cn(
                               "font-black uppercase text-[9px] px-3 py-1 rounded-lg border-white/10",
                               payMonth?.status === 'Paid' ? "text-green-500 border-green-500/30" : "text-amber-500 border-amber-500/30"
                             )}>
                                {payMonth?.status || "Pending"}
                             </Badge>
                          </div>
                       </div>
                    </Card>
                  );
                })}
             </div>
          </section>
        )}

        {/* Global Feeds & Alerts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
           <div className="lg:col-span-2 space-y-12">
              <section className="space-y-8">
                <h2 className="text-2xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Bell className="text-primary" /> Institutional Alerts
                </h2>
                <div className="space-y-4">
                  {notifications && notifications.length > 0 ? notifications.map(n => (
                    <Card key={n.id} className={cn("bg-zinc-950/40 border-white/5 rounded-2xl p-6 border transition-all", !n.isRead && "border-primary/30 bg-primary/5")}>
                      <div className="flex justify-between items-start mb-2">
                         <Badge variant="outline" className="text-[8px] font-black uppercase border-primary/20 text-primary">{n.type}</Badge>
                         <span className="text-[9px] font-black text-muted-foreground uppercase opacity-40">{format(new Date(n.timestamp), 'MMM d, HH:mm')}</span>
                      </div>
                      <h4 className="font-black text-white uppercase italic text-sm mb-1">{n.title}</h4>
                      <p className="text-xs text-muted-foreground font-medium">{n.body}</p>
                    </Card>
                  )) : (
                    <div className="py-12 text-center bg-white/2 rounded-2xl border-2 border-dashed border-white/5">
                       <Bell className="text-white/5 mx-auto mb-4" size={48} />
                       <p className="italic text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20">Registry Quiet</p>
                    </div>
                  )}
                </div>
              </section>
           </div>
           
           <div className="space-y-12">
              <section className="space-y-8">
                <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-primary" /> Identity Snapshot</h2>
                <StatCard 
                  title="Join Date" 
                  value={profileData?.createdAt ? format(new Date(profileData.createdAt), 'MMM yyyy') : 'N/A'} 
                  label="Registry Date" 
                  icon={<Calendar />} 
                  color="bg-zinc-950/40 border-white/5" 
                  iconColor="text-primary" 
                />
              </section>

              <section className="space-y-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                    <Megaphone className="text-primary" /> Broadcasts
                  </h2>
                  <Link href="/notices" className="text-[10px] font-black uppercase text-primary hover:underline tracking-widest">Archives</Link>
                </div>
                <div className="space-y-4">
                  {recentNotices?.map(notice => (
                    <Card key={notice.id} className="bg-zinc-950/40 border-white/5 rounded-2xl p-6 group backdrop-blur-3xl border border-white/5">
                      <div className="flex justify-between items-start mb-3">
                        <Badge className="bg-primary/10 text-primary text-[8px] uppercase font-black px-3 py-1 rounded-xl">Broadcast</Badge>
                        <span className="text-[9px] font-black text-muted-foreground uppercase opacity-40">{format(new Date(notice.timestamp), 'MMM d')}</span>
                      </div>
                      <h3 className="font-black text-white uppercase italic text-sm mb-1 line-clamp-1">{notice.title}</h3>
                      <p className="text-[10px] text-muted-foreground font-medium line-clamp-2 leading-relaxed">{notice.content}</p>
                    </Card>
                  ))}
                </div>
              </section>
           </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

/**
 * Reusable Statistic Card Component
 */
function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all duration-300 backdrop-blur-3xl border border-white/5 hover:scale-[1.02]", color)}>
      <CardContent className="p-6 md:p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-3 rounded-xl bg-white/5", iconColor || "text-white")}>{icon}</div>
          <p className="text-[8px] font-black uppercase tracking-widest opacity-50 italic">{label}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[9px] font-black uppercase tracking-widest opacity-70 italic">{title}</p>
          <p className="text-3xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
