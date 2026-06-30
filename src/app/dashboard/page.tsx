
'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ShieldCheck, Wallet, 
  Clock, TrendingUp, Megaphone, Plus, User as UserIcon,
  CheckCircle2, IndianRupee, AlertCircle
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
  
  const [todayDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [activeMonthId] = useState(() => format(new Date(), 'yyyy-MM'));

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

  // Registry Query
  const registryQuery = useMemoFirebase(() => {
    if (!db || !profileData) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent && profileData.studentIds?.length) return query(studentsRef, where('id', 'in', profileData.studentIds));
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    return null;
  }, [db, !!profileData, isStaff, isParent, isStudent, user?.uid, profileData?.studentIds]);
  
  const { data: registryList, loading: registryLoading } = useCollection<Student>(registryQuery);

  // Presence Query
  const presenceQuery = useMemoFirebase(() => {
    if (!db || !profileData || !todayDate) return null;
    const attRef = collection(db, 'attendance');
    if (isStaff) return query(attRef, where('date', '==', todayDate));
    if (isParent && profileData.studentIds?.length) return query(attRef, where('date', '==', todayDate), where('studentId', 'in', profileData.studentIds));
    if (isStudent && user?.uid) return query(attRef, where('date', '==', todayDate), where('studentId', '==', user.uid));
    return null;
  }, [db, !!profileData, todayDate, isStaff, isParent, isStudent, user?.uid, profileData?.studentIds]);
  
  const { data: presenceList } = useCollection<AttendanceRecord>(presenceQuery);

  // Financial Query
  const monthlyFeesQuery = useMemoFirebase(() => {
    if (!db || !profileData || !activeMonthId) return null;
    const feeRef = collection(db, 'feeHistory');
    if (isStaff) return query(feeRef, where('monthId', '==', activeMonthId));
    if (isParent && profileData.studentIds?.length) return query(feeRef, where('monthId', '==', activeMonthId), where('studentId', 'in', profileData.studentIds));
    if (isStudent && user?.uid) return query(feeRef, where('monthId', '==', activeMonthId), where('studentId', '==', user.uid));
    return null;
  }, [db, !!profileData, activeMonthId, isStaff, isParent, isStudent, user?.uid, profileData?.studentIds]);

  const { data: monthlyFees } = useCollection<FeeTransaction>(monthlyFeesQuery);

  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  const stats = useMemo(() => {
    const s = {
      total: registryList?.length || 0,
      boys: 0,
      girls: 0,
      present: 0,
      absent: 0,
      late: 0,
      boysPresent: 0,
      girlsPresent: 0,
      totalPaid: 0,
      totalPending: 0,
      totalPartial: 0,
      boysPaid: 0,
      girlsPaid: 0,
      boysPending: 0,
      girlsPending: 0,
      paidCount: 0,
    };

    if (!registryList) return s;

    const feeMap: Record<string, { paid: number, status: string }> = {};
    monthlyFees?.forEach(f => {
      if (!feeMap[f.studentId]) feeMap[f.studentId] = { paid: 0, status: '' };
      feeMap[f.studentId].paid += f.amountPaid;
      if (f.status === 'Paid') feeMap[f.studentId].status = 'Paid';
      else if (f.status === 'Partial') feeMap[f.studentId].status = 'Partial';
    });

    const presenceMap: Record<string, string> = {};
    presenceList?.forEach(a => { presenceMap[a.studentId] = a.status; });

    registryList.forEach(st => {
      const isMale = st.gender === 'Male';
      if (isMale) s.boys++; else s.girls++;

      const status = presenceMap[st.id];
      if (status === 'Present') {
        s.present++;
        if (isMale) s.boysPresent++; else s.girlsPresent++;
      } else if (status === 'Absent') s.absent++;
      else if (status === 'Late') s.late++;

      const assigned = st.totalFee || 0;
      const paid = feeMap[st.id]?.paid || 0;
      const pending = Math.max(0, assigned - paid);
      const feeStatus = feeMap[st.id]?.status;

      s.totalPaid += paid;
      s.totalPending += pending;
      if (feeStatus === 'Paid' || paid >= assigned) s.paidCount++;
      if (feeStatus === 'Partial' && paid < assigned) s.totalPartial++;

      if (isMale) {
        s.boysPaid += paid;
        s.boysPending += pending;
      } else {
        s.girlsPaid += paid;
        s.girlsPending += pending;
      }
    });
    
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
      toast({ title: "Enrollment Linked", description: "Identity handshake complete." });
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
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
          <div className="space-y-2">
            <h1 className="text-4xl md:text-5xl font-black text-white italic uppercase tracking-tighter leading-none">Institutional Cockpit</h1>
            <div className="flex items-center gap-3 text-primary text-[10px] font-black uppercase tracking-widest">
              <Clock size={14} /> {format(new Date(), 'EEEE, MMM do yyyy')}
            </div>
          </div>
          {isParent && (
            <Button onClick={() => setIsLinkDialogOpen(true)} className="bg-primary text-white h-14 px-10 rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-primary/40">
              <Plus size={18} className="mr-2" /> Associate Scholar
            </Button>
          )}
        </div>

        {isStaff && (
          <div className="space-y-20 animate-in fade-in duration-700">
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Users className="text-primary" /> Registry Analytics</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Total Students" value={stats.total.toString()} label="Global Registry" icon={<Users />} color="bg-zinc-950" iconColor="text-primary" />
                <StatCard title="Boys Registry" value={stats.boys.toString()} label="Male Scholars" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-blue-500" />
                <StatCard title="Girls Registry" value={stats.girls.toString()} label="Female Scholars" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-pink-500" />
              </div>
            </section>

            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><ShieldCheck className="text-primary" /> Presence Overview</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <StatCard title="Overall Present" value={stats.present.toString()} label="Verified Presence" icon={<CheckCircle2 />} color="bg-zinc-950" iconColor="text-green-500" />
                <StatCard title="Boys Present" value={stats.boysPresent.toString()} label="Male Presence" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-blue-400" />
                <StatCard title="Girls Present" value={stats.girlsPresent.toString()} label="Female Presence" icon={<UserIcon />} color="bg-zinc-950" iconColor="text-pink-400" />
              </div>
            </section>

            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><IndianRupee className="text-primary" /> Financial Registry</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <StatCard title="Total Collection" value={`₹${stats.totalPaid}`} label="Global Paid" icon={<Wallet />} color="bg-zinc-950" iconColor="text-green-500" />
                <StatCard title="Global Pending" value={`₹${stats.totalPending}`} label="Institutional Debt" icon={<TrendingUp />} color="bg-primary text-white" iconColor="text-white" />
                <StatCard title="Partial Payments" value={stats.totalPartial.toString()} label="Incomplete Cycles" icon={<AlertCircle />} color="bg-zinc-950" iconColor="text-amber-500" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <StatCard title="Boys Collection" value={`₹${stats.boysPaid}`} label="Male Registry Paid" icon={<IndianRupee />} color="bg-zinc-950" iconColor="text-blue-500" />
                <StatCard title="Boys Pending" value={`₹${stats.boysPending}`} label="Male Registry Debt" icon={<TrendingUp />} color="bg-zinc-950" iconColor="text-blue-300" />
                <StatCard title="Girls Collection" value={`₹${stats.girlsPaid}`} label="Female Registry Paid" icon={<IndianRupee />} color="bg-zinc-950" iconColor="text-pink-500" />
                <StatCard title="Girls Pending" value={`₹${stats.girlsPending}`} label="Female Registry Debt" icon={<TrendingUp />} color="bg-zinc-950" iconColor="text-pink-300" />
              </div>
            </section>
          </div>
        )}

        {(isParent || isStudent) && (
          <div className="space-y-16 animate-in fade-in duration-700">
            <section className="space-y-8">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                <GraduationCap className="text-primary" /> {isStudent ? 'My Scholar Identity' : 'Associated Scholars'}
              </h2>
              {registryList && registryList.length > 0 ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {registryList.map(scholar => {
                    const attToday = presenceList?.find(a => a.studentId === scholar.id);
                    const feeRecords = monthlyFees?.filter(f => f.studentId === scholar.id && f.monthId === activeMonthId) || [];
                    const paidThisMonth = feeRecords.reduce((acc, r) => acc + r.amountPaid, 0);
                    const isPaid = feeRecords.some(f => f.status === 'Paid') || (paidThisMonth >= (scholar.totalFee || 0) && (scholar.totalFee || 0) > 0);
                    return (
                      <Card key={scholar.id} className="bg-zinc-950 border-white/5 rounded-[3rem] p-10 hover:border-primary/30 transition-all border shadow-2xl relative overflow-hidden group">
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
                            <Badge className={cn("font-black uppercase text-[10px] px-4 py-1.5 rounded-xl border-none shadow-lg", attToday?.status === 'Present' ? "bg-green-600 shadow-green-600/20" : attToday?.status === 'Absent' ? "bg-primary shadow-primary/20" : "bg-zinc-800")}>{attToday?.status || "Awaiting Registry"}</Badge>
                          </div>
                          <div className="bg-white/5 rounded-3xl p-6 border border-white/5">
                            <p className="text-[8px] font-black uppercase text-muted-foreground mb-2">{format(new Date(), 'MMM yyyy')} Status</p>
                            <Badge className={cn("font-black uppercase text-[10px] px-4 py-1.5 rounded-xl border-none shadow-lg", isPaid ? "bg-green-600 shadow-green-600/20" : "bg-amber-600 shadow-amber-600/20")}>{isPaid ? "Paid" : `Pending: ₹${Math.max(0, (scholar.totalFee || 0) - paidThisMonth)}`}</Badge>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-32 bg-zinc-950/40 rounded-[3rem] border-2 border-dashed border-white/5 gap-6 text-center">
                  <ShieldAlert className="text-white/5" size={100} />
                  <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-30 italic">No scholars associated with this identity registry.</p>
                  {isParent && <Button onClick={() => setIsLinkDialogOpen(true)} className="rounded-xl bg-primary text-white font-black uppercase text-[10px] h-12 px-8">Associate Scholar</Button>}
                </div>
              )}
            </section>
          </div>
        )}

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
             <h2 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3"><Clock className="text-primary" /> Session Registry</h2>
             <Card className="bg-white/2 border border-white/10 rounded-[2.5rem] p-8 space-y-6 backdrop-blur-3xl shadow-2xl">
                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                   <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Identity</p>
                   <p className="text-[10px] font-black text-white uppercase">{profileData?.name}</p>
                </div>
                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                   <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest italic">Clearance</p>
                   <Badge className="bg-primary/20 text-primary text-[8px] font-black uppercase border-none px-3 py-1 rounded-lg italic">{profileData?.role?.replace('_', ' ')}</Badge>
                </div>
             </Card>
          </div>
        </div>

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
              <Button onClick={handleLinkStudent} disabled={isLinking} className="bg-primary text-white h-14 px-12 rounded-2xl font-black uppercase tracking-widest text-[10px]">
                {isLinking ? <Loader2 className="animate-spin" /> : "Confirm Handshake"}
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
          <p className="text-3xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
