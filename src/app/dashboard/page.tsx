
'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  Users, Calendar, GraduationCap, Loader2, Heart, 
  ShieldAlert, ClipboardCheck,
  Megaphone, Clock, Send, Plus, RefreshCw,
  Trash2, Code2, ShieldCheck, UserPlus, AlertTriangle, LogOut
} from 'lucide-react';
import Link from 'next/link';
import { collection, query, limit, orderBy, doc, where, setDoc, deleteDoc, getDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { User, Notice, Student, AttendanceRecord, Parent } from '@/lib/types';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [activeChildId, setActiveChildId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [deleteNoticeId, setDeleteNoticeId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showManualSync, setShowManualSync] = useState(false);
  
  const isRepairingRef = useRef(false);
  const repairAttemptedRef = useRef(false);

  // Authentication Guard: Redirect unauthenticated users back to login
  useEffect(() => {
    if (!userLoading && !user) {
      router.push('/');
    }
  }, [user, userLoading, router]);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);

  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
      router.push('/');
    }
  };

  const performRepair = useCallback(async (isManual = false) => {
    if (!user || !db) return;
    if (isRepairingRef.current && !isManual) return;
    
    isRepairingRef.current = true;
    setIsSyncing(true);
    
    try {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);
      
      // If doc exists, just trigger a re-render/refetch
      if (snap.exists()) {
        setRetryCount(prev => prev + 1);
        setIsSyncing(false);
        isRepairingRef.current = false;
        if (isManual) toast({ title: "Registry Verified", description: "Your institutional profile is active and synchronized." });
        return;
      }

      // If missing, attempt reconstruction
      const PRIMARY_ADMIN_EMAIL = 'darsuhail2055@gmail.com';
      const isPrimaryAdmin = user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
      
      const repairedProfile: User = {
        id: user.uid,
        name: user.displayName || user.email?.split('@')[0] || 'Institutional Member',
        email: user.email?.toLowerCase() || '',
        role: (isPrimaryAdmin ? 'PRIMARY_ADMIN' : 'STUDENT') as any,
        status: 'Active',
        studentIds: [],
      };

      await setDoc(userRef, repairedProfile, { merge: true });
      
      if (repairedProfile.role === 'STUDENT') {
        await setDoc(doc(db, 'students', user.uid), {
          id: user.uid,
          name: repairedProfile.name,
          email: repairedProfile.email,
          className: 'Pending Allocation',
          rollNumber: `NEW-${user.uid.substring(0, 5).toUpperCase()}`,
          gender: 'Male',
          section: 'A',
        }, { merge: true });
      }

      setRetryCount(prev => prev + 1);
      toast({ title: "Identity Restored", description: "Institutional profile successfully re-synchronized." });
    } catch (error) {
      console.error('Session restoration failed:', error);
      toast({ variant: "destructive", title: "Restoration Failed", description: "Please ensure you have a stable connection." });
    } finally {
      setIsSyncing(false);
      isRepairingRef.current = false;
      repairAttemptedRef.current = true;
    }
  }, [user, db, toast]);

  // Auto-Repair Trigger: If authenticated but profile is missing
  useEffect(() => {
    if (!profileLoading && !profileData && user && db && !repairAttemptedRef.current) {
      const timeout = setTimeout(() => {
        performRepair();
      }, 3000);
      return () => clearTimeout(timeout);
    }
  }, [profileLoading, profileData, user, db, performRepair]);

  // Show Manual Sync UI if stuck for more than 10 seconds
  useEffect(() => {
    if (user && !profileData && (profileLoading || isSyncing)) {
      const timeout = setTimeout(() => setShowManualSync(true), 10000);
      return () => clearTimeout(timeout);
    } else {
      setShowManualSync(false);
    }
  }, [user, profileData, profileLoading, isSyncing]);

  const role = profileData?.role;
  const isAdmin = role === 'PRIMARY_ADMIN' || role === 'SUB_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isStaff = isAdmin || isTeacher;
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';

  const allUsersQuery = useMemoFirebase(() => {
    if (!db || !isStaff || !profileData) return null;
    return collection(db, 'users');
  }, [db, isStaff, !!profileData]);
  const { data: allUsers } = useCollection<User>(allUsersQuery);

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff || !profileData) return null;
    return collection(db, 'students');
  }, [db, isStaff, !!profileData]);
  const { data: students } = useCollection<Student>(studentsQuery);

  const parentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff || !profileData) return null;
    return collection(db, 'parents');
  }, [db, isStaff, !!profileData]);
  const { data: parents } = useCollection<Parent>(parentsQuery);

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

  const currentDisplayId = isStudent ? user?.uid : activeChildId;

  const attendanceQuery = useMemoFirebase(() => {
    if (!db || !currentDisplayId || !profileData) return null;
    return query(collection(db, 'attendance'), where('studentId', '==', currentDisplayId));
  }, [db, currentDisplayId, !!profileData]);
  const { data: rawAttendance } = useCollection<AttendanceRecord>(attendanceQuery);

  const attendance = useMemo(() => {
    if (!rawAttendance) return [];
    return [...rawAttendance]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [rawAttendance]);

  useEffect(() => {
    if (children && children.length > 0 && !activeChildId) {
      setActiveChildId(children[0].id);
    }
  }, [children, activeChildId]);

  const stats = useMemo(() => {
    const totalStudents = students?.length || 0;
    const totalBoys = students?.filter(s => s.gender === 'Male').length || 0;
    const totalGirls = students?.filter(s => s.gender === 'Female').length || 0;
    const totalParents = parents?.length || 0;
    const totalStaff = allUsers?.filter(u => u.role === 'PRIMARY_ADMIN' || u.role === 'SUB_ADMIN' || u.role === 'TEACHER').length || 0;
    const totalTeachers = allUsers?.filter(u => u.role === 'TEACHER').length || 0;
    
    let attendanceItems = rawAttendance || [];
    const attendanceRate = attendanceItems.length > 0 
      ? ((attendanceItems.filter(a => a.status === 'Present').length / attendanceItems.length) * 100).toFixed(1)
      : '0.0';

    return { totalStudents, totalBoys, totalGirls, totalParents, totalTeachers, totalStaff, totalNotices: notices?.length || 0, attendanceRate };
  }, [students, parents, notices, allUsers, rawAttendance]);

  const handleDeleteNotice = () => {
    if (!db || !deleteNoticeId || !isAdmin) return;
    const docRef = doc(db, 'notices', deleteNoticeId);
    deleteDoc(docRef)
      .then(() => toast({ title: "Notice Removed" }))
      .catch((err) => errorEmitter.emit('permission-error', new FirestorePermissionError({ path: docRef.path, operation: 'delete' })))
      .finally(() => setDeleteNoticeId(null));
  };

  if (userLoading || ((profileLoading || isSyncing) && !showManualSync)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen space-y-6 bg-black">
        <Loader2 className="animate-spin text-primary" size={64} />
        <div className="text-center space-y-2">
          <p className="text-xs font-black animate-pulse text-white tracking-[0.5em] uppercase italic">DARESGHA HAQOOQ UD DEEN</p>
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.3em]">
            {user ? (isSyncing ? 'Synchronizing Identity Registry...' : 'Awaiting Institutional Session...') : 'Checking Credentials...'}
          </p>
        </div>
      </div>
    );
  }

  if (!user) return null; // Component will redirect in useEffect

  if (!profileData || showManualSync) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center space-y-6">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-2">
          <h2 className="text-3xl font-black uppercase italic tracking-tighter text-white">Identity Desynchronized</h2>
          <p className="text-xs text-muted-foreground uppercase font-bold tracking-[0.2em]">Institutional Profile Handshake Delayed</p>
        </div>
        
        <div className="max-w-md w-full p-8 bg-zinc-950 border border-white/5 rounded-[2.5rem] shadow-2xl space-y-6">
          <AlertTriangle className="mx-auto text-primary" />
          <p className="text-[10px] font-bold text-white uppercase tracking-widest leading-relaxed">
            Your authenticated session is active, but your institutional registry record is not responding. 
            Force a recovery or exit the session to retry.
          </p>
          <div className="flex flex-col gap-3">
            <Button 
              onClick={() => performRepair(true)} 
              disabled={isSyncing}
              className="w-full gap-2 bg-primary hover:bg-primary/90 text-white rounded-2xl uppercase font-black tracking-widest text-[10px] h-14 px-8 shadow-xl shadow-primary/20"
            >
              {isSyncing ? <Loader2 className="animate-spin" size={18} /> : <RefreshCw size={18} />}
              Restore Identity Registry
            </Button>
            <Button variant="outline" onClick={handleLogout} className="w-full gap-2 border-white/10 text-white rounded-2xl uppercase font-black tracking-widest text-[10px] h-14 px-8 hover:bg-white/5">
              <LogOut size={18} /> Sign Out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const activeChild = children?.find(c => c.id === activeChildId);

  return (
    <DashboardLayout user={profileData}>
      <div className="space-y-12 pb-12">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white tracking-tighter uppercase italic leading-none">Command Center</h1>
            <p className="text-muted-foreground font-bold tracking-tight opacity-70 flex items-center gap-2 uppercase text-[10px]">
              <Clock size={14} className="text-primary" /> {format(new Date(), 'PPPP')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isStaff && (
              <Button asChild className="bg-primary hover:bg-primary/90 font-black uppercase text-[10px] h-12 rounded-xl px-6">
                <Link href="/notices"><Send className="mr-2" size={16} /> Dispatch Broadcast</Link>
              </Button>
            )}
            {isAdmin && (
              <Button asChild variant="outline" className="border-white/10 font-black uppercase text-[10px] h-12 rounded-xl px-6 text-white">
                <Link href="/students"><UserPlus className="mr-2" size={16} /> Register Identity</Link>
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {isStaff ? (
            <>
              <StatCard title="Total Students" value={stats.totalStudents.toString()} icon={<Users />} trend={`${stats.totalBoys} B / ${stats.totalGirls} G`} color="bg-primary" />
              <StatCard title="Total Parents" value={stats.totalParents.toString()} icon={<Heart />} trend="Verified Links" color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
              <StatCard title="Institutional Staff" value={stats.totalStaff.toString()} icon={<ShieldCheck />} trend={`${stats.totalTeachers} Teachers`} color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
              <StatCard title="System Feeds" value={stats.totalNotices.toString()} icon={<Megaphone />} trend="Broadcast History" color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
            </>
          ) : (
            <>
              <StatCard title="Presence Score" value={`${stats.attendanceRate}%`} icon={<ClipboardCheck />} trend="Institutional Log" color="bg-primary" />
              <StatCard title="Active Notices" value={stats.totalNotices.toString()} icon={<Megaphone />} trend="Recent Updates" color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
              <StatCard title="Academic Grade" value={isStudent ? (profileData.className || 'N/A') : (activeChild?.className || 'N/A')} icon={<GraduationCap />} trend="Verified Session" color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
              <StatCard title="Security Profile" value="Active" icon={<ShieldCheck />} trend="Identity Secure" color="bg-zinc-900 border border-white/5" iconColor="text-primary" />
            </>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            {(isStudent || isParent) && (
              <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-3xl overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between border-b border-white/5 p-8">
                  <div>
                    <CardTitle className="text-xl font-black flex items-center gap-3 uppercase italic tracking-tight text-white">
                      <ClipboardCheck size={24} className="text-primary" /> Presence Tracker
                    </CardTitle>
                    <CardDescription className="text-muted-foreground font-bold mt-1 text-[10px] uppercase opacity-60">
                      {isParent ? `Monitoring: ${activeChild?.name || 'Linked Dependent'}` : 'Institutional Presence Log'}
                    </CardDescription>
                  </div>
                  {isParent && children && children.length > 1 && (
                    <select 
                      className="h-10 px-4 border rounded-xl text-[10px] bg-black font-black outline-none border-primary/20 text-white uppercase"
                      onChange={(e) => setActiveChildId(e.target.value)}
                      value={activeChildId || ''}
                    >
                      {children.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                </CardHeader>
                <CardContent className="p-8 pt-6">
                  {isParent && !activeChildId && !profileLoading && (
                    <div className="py-20 text-center text-muted-foreground/30 flex flex-col items-center gap-4">
                      <Users size={48} />
                      <p className="font-black uppercase text-xs tracking-widest">No verified linkages found</p>
                    </div>
                  )}
                  {((isParent && activeChildId) || isStudent) && (
                    <div className="space-y-4">
                      {attendance.length > 0 ? attendance.map((record, i) => (
                        <div key={i} className="flex items-center justify-between p-5 rounded-2xl bg-white/5 border border-white/5">
                          <div className="flex items-center gap-5">
                            <div className="w-10 h-10 rounded-xl bg-black flex items-center justify-center border border-white/10 text-primary">
                              <Calendar size={18} />
                            </div>
                            <div>
                              <p className="text-sm font-black text-white uppercase italic">{format(new Date(record.date), 'MMMM d, yyyy')}</p>
                              <p className="text-[9px] text-muted-foreground uppercase font-black opacity-60 tracking-widest">Logged at {record.time}</p>
                            </div>
                          </div>
                          <Badge className={cn(
                            "text-white font-black px-4 py-1.5 rounded-xl uppercase text-[9px] tracking-widest", 
                            record.status === 'Present' ? 'bg-green-600' : 
                            record.status === 'Absent' ? 'bg-primary' : 
                            'bg-amber-600'
                          )}>
                            {record.status}
                          </Badge>
                        </div>
                      )) : (
                        <div className="py-20 text-center text-muted-foreground/30 flex flex-col items-center gap-4">
                          <Clock size={48} />
                          <p className="font-black uppercase text-xs tracking-widest">No recent presence data</p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {isStaff && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-3xl overflow-hidden p-8">
                   <div className="flex items-center gap-4 mb-6">
                      <div className="p-3 bg-primary/10 rounded-2xl text-primary"><Users size={24} /></div>
                      <h3 className="font-black uppercase italic text-white text-lg">Institutional Ratio</h3>
                   </div>
                   <div className="space-y-4">
                      <div className="flex justify-between items-center text-sm font-bold">
                        <span className="text-muted-foreground uppercase text-[10px] tracking-widest">Boys Enrollment</span>
                        <span className="text-white font-black">{stats.totalBoys}</span>
                      </div>
                      <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden">
                        <div className="bg-primary h-full" style={{ width: stats.totalStudents ? `${(stats.totalBoys / stats.totalStudents) * 100}%` : '0%' }}></div>
                      </div>
                      <div className="flex justify-between items-center text-sm font-bold">
                        <span className="text-muted-foreground uppercase text-[10px] tracking-widest">Girls Enrollment</span>
                        <span className="text-white font-black">{stats.totalGirls}</span>
                      </div>
                      <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden">
                        <div className="bg-white/40 h-full" style={{ width: stats.totalStudents ? `${(stats.totalGirls / stats.totalStudents) * 100}%` : '0%' }}></div>
                      </div>
                   </div>
                </Card>
                <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-3xl overflow-hidden p-8">
                   <div className="flex items-center gap-4 mb-6">
                      <div className="p-3 bg-primary/10 rounded-2xl text-primary"><ShieldCheck size={24} /></div>
                      <h3 className="font-black uppercase italic text-white text-lg">Security Audit</h3>
                   </div>
                   <div className="space-y-4">
                      <div className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/5">
                        <span className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Registry Linkage</span>
                        <Badge className="bg-green-600 text-[8px] uppercase font-black tracking-widest">Stable</Badge>
                      </div>
                      <div className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/5">
                        <span className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">System Developer</span>
                        <Badge className="bg-primary text-[8px] uppercase font-black tracking-widest">D.S.A</Badge>
                      </div>
                   </div>
                </Card>
              </div>
            )}
          </div>
          
          <div className="space-y-8">
             <Card className="border-none shadow-2xl bg-primary text-white overflow-hidden rounded-3xl group">
                <CardHeader className="p-8 pb-4">
                  <CardTitle className="text-2xl font-black uppercase italic tracking-tighter">Academic Portal</CardTitle>
                  <CardDescription className="text-white/70 font-bold uppercase tracking-widest text-[10px]">Registry Records Access</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 p-8 pt-0">
                  <div className="flex items-center justify-between p-5 rounded-2xl bg-white/10 border border-white/10">
                    <span className="text-[10px] font-black uppercase tracking-[0.2em] opacity-80">Verification</span>
                    <span className="font-black text-2xl italic tracking-tighter">
                      {isParent ? (activeChildId ? 'Linked' : 'Pending') : 'Secured'}
                    </span>
                  </div>
                  <Button variant="secondary" className="w-full font-black uppercase text-[10px] h-14 rounded-2xl bg-white text-black hover:bg-white/90" asChild>
                    <Link href="/academics">Access Academic Vault</Link>
                  </Button>
                </CardContent>
             </Card>

             <Card className="border-white/5 bg-zinc-950 shadow-xl rounded-3xl">
                <CardHeader className="border-b border-white/5 p-6">
                  <CardTitle className="text-lg font-black flex items-center gap-3 uppercase italic text-white">
                    <Megaphone size={20} className="text-primary" /> Notice Registry
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-6 space-y-5">
                  {notices && notices.length > 0 ? notices.map((notice, i) => (
                    <div key={i} className="pb-5 border-b border-white/5 last:border-0 last:pb-0 group relative">
                      <div className="flex items-start justify-between gap-2">
                        <Link href="/notices" className="text-sm font-black text-white hover:text-primary transition-colors block uppercase italic flex-1">
                          {notice.title}
                        </Link>
                        {isAdmin && (
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 text-primary hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => setDeleteNoticeId(notice.id)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        )}
                      </div>
                      <p className="text-[9px] text-muted-foreground mt-2 font-bold uppercase tracking-widest">
                        {notice.date}
                      </p>
                    </div>
                  )) : (
                    <div className="py-12 text-center text-muted-foreground font-black uppercase text-[10px] opacity-20 tracking-widest">
                      Registry quiet
                    </div>
                  )}
                </CardContent>
             </Card>

             <Card className="border-white/5 bg-zinc-900/40 p-6 rounded-3xl">
                <div className="flex items-center gap-4 mb-4">
                  <div className="p-2 bg-primary/10 text-primary rounded-xl"><Code2 size={20} /></div>
                  <h4 className="text-xs font-black uppercase text-white tracking-widest">Developer Intel</h4>
                </div>
                <div className="space-y-2">
                  <p className="text-[10px] text-muted-foreground uppercase font-black tracking-widest">System Architect</p>
                  <p className="text-sm text-white font-black italic tracking-tighter">Dar Suhail Ashraf</p>
                </div>
             </Card>
          </div>
        </div>

        <footer className="pt-12 border-t border-white/5 flex flex-col items-center justify-center gap-6">
          <div className="text-center">
            <h3 className="text-lg font-black text-white uppercase italic tracking-tight">DARESGHA HAQOOQ UD DEEN</h3>
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-primary">ZAKIR HUSSAIN SHAH</p>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-black uppercase tracking-widest text-primary/60">
            <Code2 size={14} />
            <span>Developed by Dar Suhail Ashraf</span>
          </div>
        </footer>
      </div>

      <AlertDialog open={!!deleteNoticeId} onOpenChange={(open) => !open && setDeleteNoticeId(null)}>
        <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-black text-white uppercase italic">Purge Notice?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/60 font-bold">
              Irreversible action. This announcement will be removed from the institutional network.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white/5 text-white border-none rounded-xl font-black uppercase text-[10px] tracking-widest h-10 px-6">Abort</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteNotice} className="bg-primary hover:bg-primary/90 text-white rounded-xl font-black uppercase text-[10px] tracking-widest h-10 px-6 border-none">Confirm Purge</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, trend, color, iconColor }: { title: string, value: string, icon: React.ReactNode, trend: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all hover:scale-[1.02]", color)}>
      <CardContent className="p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-4 rounded-2xl bg-white/10", iconColor || "text-white")}>
            {icon}
          </div>
          <p className="text-[10px] font-black uppercase tracking-widest opacity-60 italic">{trend}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] font-black uppercase tracking-widest opacity-70 text-white">{title}</p>
          <p className="text-4xl font-black italic tracking-tighter text-white">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
