
'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ShieldCheck, Activity, RefreshCw, Wallet, 
  Clock, TrendingUp, Megaphone, Plus, User as UserIcon,
  CheckCircle2, XCircle, AlertCircle, IndianRupee
} from 'lucide-react';
import { collection, query, doc, where, limit, orderBy, getDocs, writeBatch } from 'firebase/firestore';
import { User, Student, AttendanceRecord, Notice, FeeTransaction } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { UserAvatar } from '@/components/ui/user-avatar';

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [linkRollId, setLinkRollId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  
  const [todayDate, setTodayDate] = useState<string | null>(null);
  const [activeMonthId, setActiveMonthId] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    setTodayDate(format(now, 'yyyy-MM-dd'));
    setActiveMonthId(format(now, 'yyyy-MM'));
  }, []);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileRef);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const role = profileData?.role;
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';
  const isStaff = isHeadAdmin || isTeacher;

  // Unified Registry Query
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

  // Today's Presence Query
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

  // Monthly Fee Query
  const monthlyFeesQuery = useMemoFirebase(() => {
    if (!db || !profileData || !activeMonthId) return null;
    const feeRef = collection(db, 'feeHistory');
    if (isStaff) return query(feeRef, where('monthId', '==', activeMonthId));
    if (isParent && profileData.studentIds?.length) {
      return query(feeRef, where('monthId', '==', activeMonthId), where('studentId', 'in', profileData.studentIds));
    }
    if (isStudent) return query(feeRef, where('monthId', '==', activeMonthId), where('studentId', '==', user?.uid));
    return null;
  }, [db, isStaff, isParent, isStudent, activeMonthId, profileData?.studentIds, user?.uid]);

  const { data: monthlyFees } = useCollection<FeeTransaction>(monthlyFeesQuery);

  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  const stats = useMemo(() => {
    const s = {
      total: registryList?.length || 0,
      boys: registryList?.filter(st => st.gender === 'Male').length || 0,
      girls: registryList?.filter(st => st.gender === 'Female').length || 0,
      
      present: presenceList?.filter(a => a.status === 'Present').length || 0,
      absent: presenceList?.filter(a => a.status === 'Absent').length || 0,
      late: presenceList?.filter(a => a.status === 'Late').length || 0,

      boysPresent: presenceList?.filter(a => a.status === 'Present' && a.gender === 'Male').length || 0,
      boysAbsent: presenceList?.filter(a => a.status === 'Absent' && a.gender === 'Male').length || 0,
      boysLate: presenceList?.filter(a => a.status === 'Late' && a.gender === 'Male').length || 0,

      girlsPresent: presenceList?.filter(a => a.status === 'Present' && a.gender === 'Female').length || 0,
      girlsAbsent: presenceList?.filter(a => a.status === 'Absent' && a.gender === 'Female').length || 0,
      girlsLate: presenceList?.filter(a => a.status === 'Late' && a.gender === 'Female').length || 0,

      monthlyPaid: 0,
      monthlyPending: 0,
      monthlySettled: 0,
      monthlyPendingCount: 0,

      boysMonthlyPaid: 0,
      boysMonthlyPending: 0,
      boysMonthlySettled: 0,

      girlsMonthlyPaid: 0,
      girlsMonthlyPending: 0,
      girlsMonthlySettled: 0,
    };
    
    if (registryList) {
      registryList.forEach(st => {
        const record = monthlyFees?.find(f => f.studentId === st.id);
        const assigned = st.totalFee || 0;
        const paid = record?.amountPaid || 0;
        const pending = Math.max(0, assigned - paid);
        const settled = record?.status === 'Settled';

        s.monthlyPaid += paid;
        s.monthlyPending += pending;
        if (settled) s.monthlySettled++;
        else s.monthlyPendingCount++;

        if (st.gender === 'Male') {
          s.boysMonthlyPaid += paid;
          s.boysMonthlyPending += pending;
          if (settled) s.boysMonthlySettled++;
        } else {
          s.girlsMonthlyPaid += paid;
          s.girlsMonthlyPending += pending;
          if (settled) s.girlsMonthlySettled++;
        }
      });
    }
    
    return s;
  }, [registryList, presenceList, monthlyFees]);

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
      toast({ title: "Enrollment Complete" });
      setLinkRollId('');
      setIsLinkDialogOpen(false);
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setIsLinking(false);
    }
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Establishing Identity Registry...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-16 pb-32">
        
        {/* INSTITUTIONAL HEADER */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
          <div className="space-y-2">
            <h1 className="text-4xl md:text-5xl font-black text-white italic uppercase tracking-tighter leading-none">Institutional Cockpit</h1>
            <div className="flex items-center gap-3 text-primary text-[10px] font-black uppercase tracking-widest">
              <Clock size={14} /> {todayDate ? format(new Date(), 'EEEE, MMM do yyyy') : 'Syncing Time...'}
            </div>
          </div>
          
          {isParent && (
            <Button onClick={() => setIsLinkDialogOpen(true)} className="bg-primary text-white h-14 px-10 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-primary/40">
              <Plus size={18} className="mr-2" /> Associate New Scholar
            </Button>
          )}
        </div>

        {/* --- ADMIN / STAFF GRANULAR DASHBOARD --- */}
        {isStaff && (
          <div className="space-y-16 animate-in fade-in duration-700">
            
            {/* 👥 REGISTRY SUMMARY */}
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Users className="text-primary" /> Registry Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Total Students" value={stats.total.toString()} label="Institutional Population" icon={<Users />} color="bg-zinc-950" iconColor="text-primary" />
                <StatCard title="Total Boys" value={stats.boys.toString()} label="Male Registry" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-blue-500" />
                <StatCard title="Total Girls" value={stats.girls.toString()} label="Female Registry" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-pink-500" />
              </div>
            </section>

            {/* 📅 OVERALL ATTENDANCE */}
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><ShieldCheck className="text-primary" /> Overall Presence Summary</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Overall Present" value={stats.present.toString()} label="Verified Presence" icon={<CheckCircle2 />} color="bg-zinc-950" iconColor="text-green-500" />
                <StatCard title="Overall Absent" value={stats.absent.toString()} label="Missing Identity" icon={<XCircle />} color="bg-zinc-950" iconColor="text-primary" />
                <StatCard title="Overall Late" value={stats.late.toString()} label="Temporal Delay" icon={<Clock />} color="bg-zinc-950" iconColor="text-amber-500" />
              </div>
            </section>

            {/* 👦 BOYS ATTENDANCE */}
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-blue-500" /> Boys Presence Monitoring</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Boys Present" value={stats.boysPresent.toString()} label="Male Presence" icon={<CheckCircle2 />} color="bg-blue-500/5 border-blue-500/20" iconColor="text-blue-500" />
                <StatCard title="Boys Absent" value={stats.boysAbsent.toString()} label="Male Absentee" icon={<XCircle />} color="bg-blue-500/5 border-blue-500/20" iconColor="text-blue-500" />
                <StatCard title="Boys Late" value={stats.boysLate.toString()} label="Male Latecomers" icon={<Clock />} color="bg-blue-500/5 border-blue-500/20" iconColor="text-blue-500" />
              </div>
            </section>

            {/* 👧 GIRLS ATTENDANCE */}
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Activity className="text-pink-500" /> Girls Presence Monitoring</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Girls Present" value={stats.girlsPresent.toString()} label="Female Presence" icon={<CheckCircle2 />} color="bg-pink-500/5 border-pink-500/20" iconColor="text-pink-500" />
                <StatCard title="Girls Absent" value={stats.girlsAbsent.toString()} label="Female Absentee" icon={<XCircle />} color="bg-pink-500/5 border-pink-500/20" iconColor="text-pink-500" />
                <StatCard title="Girls Late" value={stats.girlsLate.toString()} label="Female Latecomers" icon={<Clock />} color="bg-pink-500/5 border-pink-500/20" iconColor="text-pink-500" />
              </div>
            </section>

            {/* 💰 MONTHLY FEE SUMMARY */}
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><IndianRupee className="text-primary" /> Monthly Settlement (Current Cycle)</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard title="Monthly Paid" value={`₹${stats.monthlyPaid}`} label="Active Collection" icon={<Wallet />} color="bg-primary text-white" iconColor="text-white" />
                <StatCard title="Monthly Pending" value={`₹${stats.monthlyPending}`} label="Outstanding Debt" icon={<TrendingUp />} color="bg-zinc-950" iconColor="text-primary" />
                <StatCard title="Settled Scholars" value={stats.monthlySettled.toString()} label="Cleared Profiles" icon={<CheckCircle2 />} color="bg-zinc-950" iconColor="text-green-500" />
                <StatCard title="Pending Scholars" value={stats.monthlyPendingCount.toString()} label="Awaiting Payment" icon={<AlertCircle />} color="bg-zinc-950" iconColor="text-amber-500" />
              </div>
            </section>

            {/* 👦👧 GENDER-WISE FEES */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
               <section className="space-y-8">
                  <h2 className="text-lg font-black text-blue-500 uppercase italic flex items-center gap-3"><IndianRupee /> Boys Monthly Stats</h2>
                  <div className="grid grid-cols-2 gap-4">
                     <StatCard title="Boys Paid" value={`₹${stats.boysMonthlyPaid}`} label="Male Collection" icon={<Wallet size={16}/>} color="bg-zinc-950" iconColor="text-blue-500" />
                     <StatCard title="Boys Pending" value={`₹${stats.boysMonthlyPending}`} label="Male Debt" icon={<TrendingUp size={16}/>} color="bg-zinc-950" iconColor="text-blue-500" />
                  </div>
               </section>
               <section className="space-y-8">
                  <h2 className="text-lg font-black text-pink-500 uppercase italic flex items-center gap-3"><IndianRupee /> Girls Monthly Stats</h2>
                  <div className="grid grid-cols-2 gap-4">
                     <StatCard title="Girls Paid" value={`₹${stats.girlsMonthlyPaid}`} label="Female Collection" icon={<Wallet size={16}/>} color="bg-zinc-950" iconColor="text-pink-500" />
                     <StatCard title="Girls Pending" value={`₹${stats.girlsMonthlyPending}`} label="Female Debt" icon={<TrendingUp size={16}/>} color="bg-zinc-950" iconColor="text-pink-500" />
                  </div>
               </section>
            </div>

          </div>
        )}

        {/* --- PARENT DASHBOARD --- */}
        {isParent && (
          <div className="space-y-16 animate-in fade-in duration-700">
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><GraduationCap className="text-primary" /> Scholar Network Details</h2>
              {registryList && registryList.length > 0 ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {registryList.map(scholar => {
                    const attToday = presenceList?.find(a => a.studentId === scholar.id);
                    const feeRecord = monthlyFees?.find(f => f.studentId === scholar.id);
                    const isSettled = feeRecord?.status === 'Settled';
                    
                    return (
                      <Card key={scholar.id} className="bg-zinc-950 border-white/5 rounded-[3rem] p-10 hover:border-primary/30 transition-all border shadow-2xl relative overflow-hidden group">
                        <div className="absolute top-0 right-0 p-10 opacity-5 group-hover:opacity-10 transition-opacity">
                          <GraduationCap size={150} />
                        </div>
                        <div className="flex flex-col sm:flex-row items-center gap-8 mb-10">
                          <UserAvatar src={scholar.avatar} name={scholar.name} role="STUDENT" gender={scholar.gender} size="lg" className="ring-4 ring-primary/20" />
                          <div className="text-center sm:text-left">
                            <h3 className="text-2xl font-black text-white uppercase italic tracking-tighter">{scholar.name}</h3>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40 mt-1">Roll: {scholar.rollNumber} • {scholar.className}</p>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-6 relative z-10">
                          <div className="bg-white/5 rounded-3xl p-6 border border-white/5">
                            <p className="text-[8px] font-black uppercase text-muted-foreground mb-2">Presence Today</p>
                            <Badge className={cn(
                              "font-black uppercase text-[10px] px-4 py-1.5 rounded-xl border-none shadow-lg",
                              attToday?.status === 'Present' ? "bg-green-600 shadow-green-600/20" : attToday?.status === 'Absent' ? "bg-primary shadow-primary/20" : "bg-zinc-800"
                            )}>
                              {attToday?.status || "Awaiting Registry"}
                            </Badge>
                          </div>
                          <div className="bg-white/5 rounded-3xl p-6 border border-white/5">
                            <p className="text-[8px] font-black uppercase text-muted-foreground mb-2">{format(new Date(), 'MMM yyyy')} Status</p>
                            <Badge className={cn(
                              "font-black uppercase text-[10px] px-4 py-1.5 rounded-xl border-none shadow-lg",
                              isSettled ? "bg-green-600 shadow-green-600/20" : "bg-amber-600 shadow-amber-600/20"
                            )}>
                              {isSettled ? "Settled" : `Pending: ₹${Math.max(0, (scholar.totalFee || 0) - (feeRecord?.amountPaid || 0))}`}
                            </Badge>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-32 bg-zinc-950/40 rounded-[3rem] border-2 border-dashed border-white/5 gap-6 text-center">
                  <ShieldAlert className="text-white/5" size={100} />
                  <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-30 italic">No scholars associated with this registry.</p>
                  <Button onClick={() => setIsLinkDialogOpen(true)} className="rounded-xl bg-primary text-white font-black uppercase text-[10px] h-12 px-8 hover:bg-primary/90 transition-colors">Enroll Scholar</Button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* 📢 BROADCASTS & SESSION */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
          <div className="lg:col-span-2 space-y-8">
            <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Megaphone className="text-primary" /> Institutional Broadcasts</h2>
            <div className="space-y-4">
              {recentNotices && recentNotices.length > 0 ? (
                recentNotices.map(notice => (
                  <Card key={notice.id} className="bg-zinc-950/60 border-white/5 rounded-3xl p-8 hover:border-primary/20 transition-all border shadow-xl backdrop-blur-3xl">
                    <div className="flex justify-between items-start mb-4">
                      <Badge className="bg-primary/10 text-primary text-[8px] uppercase font-black px-3 py-1 rounded-xl">System Alert</Badge>
                      <span className="text-[8px] font-black text-muted-foreground uppercase opacity-40 italic">{format(new Date(notice.timestamp), 'MMM d, yyyy')}</span>
                    </div>
                    <h3 className="font-black text-white uppercase italic text-sm mb-2">{notice.title}</h3>
                    <p className="text-[10px] text-muted-foreground font-medium leading-relaxed">{notice.content}</p>
                  </Card>
                ))
              ) : <div className="p-20 text-center text-white/10 uppercase font-black text-[10px]">No active broadcasts</div>}
            </div>
          </div>
          <div className="space-y-8">
             <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><RefreshCw className="text-primary" /> Session Snapshot</h2>
             <Card className="bg-white/2 border border-white/10 rounded-[2.5rem] p-8 space-y-6 backdrop-blur-3xl shadow-2xl">
                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                   <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Identity Registry</p>
                   <p className="text-[10px] font-black text-white uppercase">{profileData?.name}</p>
                </div>
                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                   <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Clearance</p>
                   <Badge className="bg-primary/20 text-primary text-[8px] font-black uppercase border-none px-3 py-1 rounded-lg italic">{profileData?.role?.replace('_', ' ')}</Badge>
                </div>
                <div className="flex justify-between items-center">
                   <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Enrollment</p>
                   <p className="text-[10px] font-black text-white uppercase">{profileData?.createdAt ? format(new Date(profileData.createdAt), 'MMM yyyy') : 'N/A'}</p>
                </div>
             </Card>
          </div>
        </div>

        {/* LINK SCHOLAR DIALOG */}
        <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
          <DialogContent className="bg-zinc-950 border-white/10 rounded-[3rem] text-white p-10">
            <DialogHeader className="pb-6 border-b border-white/5">
              <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Associate Scholar Identity</DialogTitle>
            </DialogHeader>
            <div className="space-y-6 py-10">
              <div className="space-y-3">
                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Scholar Roll ID</Label>
                <Input placeholder="e.g. S-1234" className="h-16 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase text-xl tracking-widest text-center" value={linkRollId} onChange={(e) => setLinkRollId(e.target.value)} />
              </div>
            </div>
            <DialogFooter className="gap-4">
              <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white h-14 rounded-2xl">Abort</Button>
              <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-14 px-12 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
                {isLinking ? <Loader2 className="animate-spin" /> : "Confirm Linkage"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2.5rem] overflow-hidden transition-all duration-300 backdrop-blur-3xl border border-white/5 hover:scale-[1.02] shadow-2xl relative group", color)}>
      <CardContent className="p-8">
        <div className="flex justify-between items-start mb-8">
          <div className={cn("p-4 rounded-2xl bg-white/5 group-hover:scale-110 transition-transform", iconColor || "text-white")}>{icon}</div>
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
