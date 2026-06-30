'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ShieldCheck, Heart, Activity, RefreshCw, Wallet, 
  Mail, Calendar, Megaphone, Clock, TrendingUp, Bell, Plus, Link as LinkIcon,
  User as UserIcon
} from 'lucide-react';
import { collection, query, doc, where, setDoc, getDoc, limit, orderBy, getDocs, writeBatch } from 'firebase/firestore';
import { User, Student, AttendanceRecord, FeePayment, Notice } from '@/lib/types';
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
 * RESTORED Institutional Dashboard Cockpit
 * 
 * High-clearance oversight for HAQOOQ UD DEEN.
 * Optimized for absolute stability and multi-module visibility.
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
  
  // Temporal data state to prevent hydration collisions
  const [todayDate, setTodayDate] = useState<string | null>(null);
  const [currentMonth, setCurrentMonth] = useState<string | null>(null);
  
  const isRepairingRef = useRef(false);

  useEffect(() => {
    setTodayDate(format(new Date(), 'yyyy-MM-dd'));
    setCurrentMonth(format(new Date(), 'yyyy-MM'));
  }, []);

  // Auth Identity Handshake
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
    }, 15000);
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

  // Registry Query Logic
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

  // Attendance Handshake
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

  // Financial Handshake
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

  // Broadcast Registry
  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  // Institutional Analytics
  const stats = useMemo(() => {
    const s = {
      population: registryList?.length || 0,
      boys: registryList?.filter(st => st.gender === 'Male').length || 0,
      girls: registryList?.filter(st => st.gender === 'Female').length || 0,
      present: presenceList?.filter(a => a.status === 'Present').length || 0,
      absent: presenceList?.filter(a => a.status === 'Absent').length || 0,
      late: presenceList?.filter(a => a.status === 'Late').length || 0,
      collected: financeList?.reduce((acc, p) => acc + (p.amountPaid || 0), 0) || 0,
      pending: 0,
      isInitial: !registryList && registryLoading
    };
    
    if (registryList) {
      const totalExpected = (registryList.length) * 100; // BASE_FEE = 100
      s.pending = Math.max(0, totalExpected - s.collected);
    }
    
    return s;
  }, [registryList, presenceList, financeList, registryLoading]);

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
      toast({ title: "Registry Handshake Restored" });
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
        toast({ variant: "destructive", title: "Scholar ID Not Found" });
        return;
      }
      const student = snap.docs[0].data() as Student;
      if (profileData.studentIds?.includes(student.id)) {
        toast({ title: "Identity Already Associated" });
        return;
      }
      const batch = writeBatch(db);
      const parentRef = doc(db, 'users', user.uid);
      const studentRef = doc(db, 'students', student.id);
      const newStudentIds = [...(profileData.studentIds || []), student.id];
      batch.update(parentRef, { studentIds: newStudentIds });
      batch.update(studentRef, { parentId: user.uid });
      await batch.commit();
      toast({ title: "Enrollment Complete", description: "Identity registry synchronized." });
      setLinkRollId('');
      setIsLinkDialogOpen(false);
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setIsLinking(false);
    }
  };

  if (userLoading || (profileLoading && !showTimeoutUI)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Establishing Identity Registry...</p>
      </div>
    );
  }

  if (showTimeoutUI && !profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Delayed</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest max-w-xs leading-relaxed">
            Institutional connectivity is limited. Authorize registry repair to continue.
          </p>
          <Button onClick={performRepair} disabled={isSyncing} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase text-[10px] tracking-widest mt-4">
            {isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}
            Authorize Restoration
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-12 pb-24">
        
        {/* HEADER UNIT */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
          <div className="space-y-2">
            <h1 className="text-4xl md:text-5xl font-black text-white italic uppercase tracking-tighter leading-none">Institutional Cockpit</h1>
            <div className="flex items-center gap-3 text-primary text-[10px] font-black uppercase tracking-widest">
              <Clock size={14} /> {format(new Date(), 'EEEE, MMM do yyyy')}
            </div>
          </div>
          
          {isParent && (
            <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
              <DialogTrigger asChild>
                <Button className="bg-primary text-white h-14 px-8 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
                  <Plus size={18} className="mr-2" /> Link New Scholar
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2rem] text-white">
                <DialogHeader className="pb-4 border-b border-white/5">
                  <DialogTitle className="text-xl font-black uppercase italic tracking-tighter">Associate Scholar Identity</DialogTitle>
                </DialogHeader>
                <div className="space-y-6 py-8">
                  <div className="space-y-3">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Scholar Roll ID</Label>
                    <Input 
                      placeholder="e.g. S-1234" 
                      className="h-14 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase text-lg tracking-widest" 
                      value={linkRollId} 
                      onChange={(e) => setLinkRollId(e.target.value)} 
                    />
                  </div>
                </div>
                <DialogFooter className="gap-4">
                  <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white">Abort</Button>
                  <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-12 px-8 rounded-xl font-black uppercase tracking-widest text-[10px]">Confirm Link</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>

        {/* GLOBAL STATISTICS MODULE */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 animate-in slide-in-from-bottom-4 duration-700">
          <StatCard 
            title={isParent ? "Children Enrolled" : "Population Registry"} 
            value={stats.isInitial ? "..." : stats.population.toString()} 
            label={isStaff ? `${stats.boys} Boys • ${stats.girls} Girls` : "Linked Identities"} 
            icon={<Users />} 
            color="bg-zinc-950 border-white/5" 
            iconColor="text-primary" 
          />
          <StatCard 
            title="Today's Presence" 
            value={stats.isInitial ? "..." : `${stats.present}/${stats.population}`} 
            label={`${stats.absent} Absent • ${stats.late} Late`} 
            icon={<ShieldCheck />} 
            color="bg-green-600/10 border-green-600/20" 
            iconColor="text-green-500" 
          />
          <StatCard 
            title="Collection Ledger" 
            value={stats.isInitial ? "..." : `₹${stats.collected}`} 
            label={currentMonth || "Loading..."} 
            icon={<Wallet />} 
            color="bg-primary text-white shadow-2xl shadow-primary/20" 
          />
          <StatCard 
            title="Pending Debt" 
            value={stats.isInitial ? "..." : `₹${stats.pending}`} 
            label="Registry Balance" 
            icon={<TrendingUp />} 
            color="bg-zinc-950 border-white/5" 
            iconColor="text-primary" 
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          {/* MAIN COLUMN MODULES */}
          <div className="lg:col-span-2 space-y-12">
            
            {/* PARENTAL SCHOLAR NETWORK */}
            {isParent && registryList && registryList.length > 0 && (
              <section className="space-y-8 animate-in fade-in duration-1000">
                 <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><GraduationCap className="text-primary" /> Scholar Network Details</h2>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {registryList.map(scholar => {
                      const attToday = presenceList?.find(a => a.studentId === scholar.id);
                      return (
                        <Card key={scholar.id} className="bg-zinc-950 border-white/5 rounded-[2.5rem] p-8 hover:border-primary/30 transition-all group overflow-hidden border">
                           <div className="flex items-center gap-6 mb-8">
                              <UserAvatar src={scholar.avatar} name={scholar.name} role="STUDENT" gender={scholar.gender} size="lg" className="ring-2 ring-primary/20" />
                              <div>
                                 <h3 className="text-xl font-black text-white uppercase italic tracking-tighter">{scholar.name}</h3>
                                 <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll ID: {scholar.rollNumber} • {scholar.className}</p>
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
                                 <p className="text-[8px] font-black uppercase text-muted-foreground">Registry Access</p>
                                 <Link href="/attendance" className="text-[9px] font-black text-primary uppercase hover:underline">View History</Link>
                              </div>
                           </div>
                        </Card>
                      );
                    })}
                 </div>
              </section>
            )}

            {isParent && !registryLoading && (!registryList || registryList.length === 0) && (
              <div className="flex flex-col items-center justify-center py-20 text-center gap-6 bg-zinc-950 border-2 border-dashed border-white/5 rounded-[3rem]">
                 <ShieldAlert className="text-white/5" size={80} />
                 <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-30 italic">No scholars associated with this registry.</p>
                 <Button onClick={() => setIsLinkDialogOpen(true)} variant="outline" className="h-12 rounded-xl px-8 font-black uppercase text-[10px] border-white/10 text-white">Enroll Scholar</Button>
              </div>
            )}

            {/* STAFF ANALYTICS MODULE */}
            {isStaff && (
              <section className="space-y-8 animate-in fade-in duration-1000">
                 <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-primary" /> Institutional Presence Monitoring</h2>
                 <Card className="bg-zinc-950 border-white/5 rounded-[2.5rem] p-10 overflow-hidden relative border shadow-2xl">
                    <div className="absolute top-0 right-0 p-10 opacity-5">
                       <ShieldCheck size={200} />
                    </div>
                    <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-10">
                       <div className="space-y-2">
                          <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Presence Ratio</p>
                          <p className="text-4xl font-black text-green-500 italic">{stats.isInitial ? "..." : `${Math.round((stats.present / (stats.population || 1)) * 100 || 0)}%`}</p>
                       </div>
                       <div className="space-y-2">
                          <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Absence Rate</p>
                          <p className="text-4xl font-black text-primary italic">{stats.isInitial ? "..." : `${Math.round((stats.absent / (stats.population || 1)) * 100 || 0)}%`}</p>
                       </div>
                       <div className="space-y-2">
                          <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Reporting Status</p>
                          <Badge className="bg-primary/20 text-primary border-none font-black uppercase text-[10px] px-4 py-2 rounded-xl">Real-Time Sync</Badge>
                       </div>
                    </div>
                 </Card>
              </section>
            )}
          </div>

          {/* SIDE COLUMN MODULES */}
          <div className="space-y-12">
            
            {/* BROADCAST MODULE */}
            <section className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Megaphone className="text-primary" size={20} /> Broadcasts
                </h2>
                <Link href="/notices" className="text-[9px] font-black uppercase text-primary tracking-widest hover:underline">View All</Link>
              </div>
              <div className="space-y-4">
                {recentNotices && recentNotices.length > 0 ? (
                  recentNotices.map(notice => (
                    <Card key={notice.id} className="bg-zinc-950 border-white/5 rounded-2xl p-6 hover:border-primary/20 transition-all group backdrop-blur-3xl border">
                      <div className="flex justify-between items-start mb-3">
                        <Badge className="bg-primary/10 text-primary text-[8px] uppercase font-black px-3 py-1 rounded-xl">System Alert</Badge>
                        <span className="text-[8px] font-black text-muted-foreground uppercase opacity-40">{format(new Date(notice.timestamp), 'MMM d')}</span>
                      </div>
                      <h3 className="font-black text-white uppercase italic text-sm mb-1 line-clamp-1">{notice.title}</h3>
                      <p className="text-[10px] text-muted-foreground font-medium line-clamp-2 leading-relaxed">{notice.content}</p>
                    </Card>
                  ))
                ) : (
                  <div className="p-10 text-center border border-dashed border-white/5 rounded-2xl">
                     <p className="text-[9px] font-black uppercase text-muted-foreground opacity-20">No active broadcasts</p>
                  </div>
                )}
              </div>
            </section>

            {/* SESSION SNAPSHOT MODULE */}
            <section className="space-y-6">
               <h2 className="text-lg font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Clock size={20} className="text-primary" /> Session Snapshot</h2>
               <div className="bg-white/2 border border-white/10 rounded-[2rem] p-6 space-y-4 backdrop-blur-3xl">
                  <div className="flex justify-between items-center pb-4 border-b border-white/5">
                     <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Authorized Registry</p>
                     <p className="text-[10px] font-black text-white uppercase">{profileData?.name}</p>
                  </div>
                  <div className="flex justify-between items-center pb-4 border-b border-white/5">
                     <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Identity Clearance</p>
                     <Badge className="bg-primary/20 text-primary text-[8px] font-black uppercase rounded-lg border-none">{profileData?.role?.replace('_', ' ')}</Badge>
                  </div>
                  <div className="flex justify-between items-center">
                     <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Enrollment Date</p>
                     <p className="text-[10px] font-black text-white uppercase">{profileData?.createdAt ? format(new Date(profileData.createdAt), 'MMM yyyy') : 'N/A'}</p>
                  </div>
               </div>
            </section>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all duration-300 backdrop-blur-3xl border hover:scale-[1.02] shadow-xl", color)}>
      <CardContent className="p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-3 rounded-2xl bg-white/5", iconColor || "text-white")}>{icon}</div>
          <p className="text-[8px] font-black uppercase tracking-widest opacity-50 italic">{label}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70 italic">{title}</p>
          <p className="text-4xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
