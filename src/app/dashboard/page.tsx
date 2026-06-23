'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Users, GraduationCap, Loader2, 
  ShieldAlert, ShieldCheck, Heart, PieChart, Activity, RefreshCw, Wallet, 
  Mail, Calendar, Megaphone, Clock, Link as LinkIcon, User as UserIcon
} from 'lucide-react';
import { collection, query, doc, where, setDoc, getDoc, limit, orderBy } from 'firebase/firestore';
import { User, Student, AttendanceRecord, FeePayment, Notice } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import Link from 'next/link';

export default function Dashboard() {
  const { user, loading: userLoading } = useUser();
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
  const usersQuery = useMemoFirebase(() => {
    if (!db || !isHeadAdmin) return null;
    return collection(db, 'users');
  }, [db, isHeadAdmin]);
  const { data: allUsers } = useCollection<User>(usersQuery);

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

  // --- STUDENT / PARENT QUERIES ---
  const personalAttendanceQuery = useMemoFirebase(() => {
    if (!db || !isStudent || !user?.uid) return null;
    return query(collection(db, 'attendance'), where('studentId', '==', user?.uid), orderBy('date', 'desc'), limit(20));
  }, [db, isStudent, user?.uid]);
  const { data: studentAttendance } = useCollection<AttendanceRecord>(personalAttendanceQuery);

  const personalFeeQuery = useMemoFirebase(() => {
    if (!db || !isStudent || !user?.uid || !currentMonth) return null;
    return query(collection(db, 'payments'), where('studentId', '==', user?.uid), where('month', '==', currentMonth));
  }, [db, isStudent, user?.uid, currentMonth]);
  const { data: studentFee } = useCollection<FeePayment>(personalFeeQuery);

  const parentChildrenQuery = useMemoFirebase(() => {
    if (!db || !isParent || !profileData?.studentIds?.length) return null;
    return query(collection(db, 'students'), where('id', 'in', profileData.studentIds));
  }, [db, isParent, profileData?.studentIds]);
  const { data: childrenList, loading: loadingChildren } = useCollection<Student>(parentChildrenQuery);

  const parentAttendanceQuery = useMemoFirebase(() => {
    if (!db || !isParent || !profileData?.studentIds?.length) return null;
    return query(collection(db, 'attendance'), where('studentId', 'in', profileData.studentIds), orderBy('date', 'desc'));
  }, [db, isParent, profileData?.studentIds]);
  const { data: childrenAttendance } = useCollection<AttendanceRecord>(parentAttendanceQuery);

  const parentFeesQuery = useMemoFirebase(() => {
    if (!db || !isParent || !profileData?.studentIds?.length || !currentMonth) return null;
    return query(collection(db, 'payments'), where('studentId', 'in', profileData.studentIds), where('month', '==', currentMonth));
  }, [db, isParent, profileData?.studentIds, currentMonth]);
  const { data: childrenFees } = useCollection<FeePayment>(parentFeesQuery);

  // --- GLOBAL NOTICES ---
  const noticesQuery = useMemoFirebase(() => {
    if (!db) return null;
    return query(collection(db, 'notices'), orderBy('date', 'desc'), limit(5));
  }, [db]);
  const { data: recentNotices } = useCollection<Notice>(noticesQuery);

  // --- STATS DERIVATION ---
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

  const detailedAttendanceStats = useMemo(() => {
    if (!studentsList) return null;
    
    const stats = {
      total: studentsList.length,
      present: 0,
      absent: 0,
      late: 0,
      boys: { total: 0, present: 0, absent: 0, late: 0 },
      girls: { total: 0, present: 0, absent: 0, late: 0 },
    };

    // Pre-map scholars by ID for performance
    const studentMap = new Map(studentsList.map(s => [s.id, s]));

    studentsList.forEach(s => {
      if (s.gender === 'Male') stats.boys.total++;
      else if (s.gender === 'Female') stats.girls.total++;
    });

    todayAttendance?.forEach(a => {
      const s = studentMap.get(a.studentId);
      if (!s) return;

      if (a.status === 'Present') {
        stats.present++;
        if (s.gender === 'Male') stats.boys.present++;
        else if (s.gender === 'Female') stats.girls.present++;
      } else if (a.status === 'Absent') {
        stats.absent++;
        if (s.gender === 'Male') stats.boys.absent++;
        else if (s.gender === 'Female') stats.girls.absent++;
      } else if (a.status === 'Late') {
        stats.late++;
        if (s.gender === 'Male') stats.boys.late++;
        else if (s.gender === 'Female') stats.girls.late++;
      }
    });

    return stats;
  }, [studentsList, todayAttendance]);

  const performRepair = useCallback(() => {
    if (!user || !db || isRepairingRef.current) return;
    isRepairingRef.current = true;
    setIsSyncing(true);
    const userRef = doc(db, 'users', user.uid);
    getDoc(userRef)
      .then((snap) => {
        if (!snap.exists()) {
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
        toast({ title: "Identity Registry Re-Synced" });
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
        <div className="text-center space-y-2">
          <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white animate-pulse">Establishing Identity Handshake...</p>
        </div>
      </div>
    );
  }

  if (showTimeoutUI && !profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The institutional registry could not verify your session.</p>
          <div className="flex flex-col gap-3 pt-4">
            <Button onClick={performRepair} disabled={isSyncing} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20 transition-all">
              {isSyncing ? <Loader2 className="animate-spin mr-2" /> : <RefreshCw className="mr-2" size={16} />}
              Authorize Identity Restoration
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-10 pb-12">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <h1 className="text-3xl md:text-4xl font-black text-white italic uppercase tracking-tighter">Institutional Cockpit</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">{role?.replace('_', ' ')} PORTAL</p>
          </div>
        </div>

        {/* --- STAFF DASHBOARD --- */}
        {isStaff && detailedAttendanceStats && (
          <>
            <section className="space-y-6">
              <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                <Activity className="text-primary" /> Daily Presence Logs
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-8">
                <StatCard title="Total Students" value={detailedAttendanceStats.total.toString()} label="Enrollment" icon={<Users />} color="bg-zinc-950/40 border-white/5" />
                <StatCard title="Present Today" value={detailedAttendanceStats.present.toString()} label="Registry" icon={<ShieldCheck />} color="bg-green-600/10 border-green-600/20" iconColor="text-green-500" />
                <StatCard title="Absent Today" value={detailedAttendanceStats.absent.toString()} label="Missing Units" icon={<ShieldAlert />} color="bg-primary/10 border-primary/20" iconColor="text-primary" />
                <StatCard title="Late Scholars" value={detailedAttendanceStats.late.toString()} label="Timing Audit" icon={<Clock />} color="bg-amber-600/10 border-amber-600/20" iconColor="text-amber-500" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <GenderStatCard 
                  title="Boys Presence Registry" 
                  total={detailedAttendanceStats.boys.total}
                  present={detailedAttendanceStats.boys.present}
                  absent={detailedAttendanceStats.boys.absent}
                  late={detailedAttendanceStats.boys.late}
                  gender="Male"
                />
                <GenderStatCard 
                  title="Girls Presence Registry" 
                  total={detailedAttendanceStats.girls.total}
                  present={detailedAttendanceStats.girls.present}
                  absent={detailedAttendanceStats.girls.absent}
                  late={detailedAttendanceStats.girls.late}
                  gender="Female"
                />
              </div>
            </section>

            {isHeadAdmin && (
              <section className="space-y-6">
                <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <ShieldCheck className="text-primary" /> Population Audit
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 md:gap-8">
                  <StatCard title="Head Admin" value={roleStats.admins.toString()} label="Authority" icon={<ShieldAlert />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-primary" />
                  <StatCard title="Staff Teachers" value={roleStats.teachers.toString()} label="Instructional" icon={<Users />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-blue-500" />
                  <StatCard title="Active Scholars" value={roleStats.students.toString()} label="Enrollment" icon={<GraduationCap />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-green-500" />
                  <StatCard title="Guardians" value={roleStats.parents.toString()} label="Parents" icon={<Heart />} color="bg-zinc-950/40 border-white/5 shadow-2xl" iconColor="text-pink-500" />
                  <StatCard title="Registry Total" value={roleStats.total.toString()} label="System Total" icon={<Users />} color="bg-primary text-white shadow-xl shadow-primary/20" />
                </div>
              </section>
            )}
          </>
        )}

        {/* --- STUDENT DASHBOARD --- */}
        {isStudent && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              <section className="space-y-6">
                <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Activity className="text-primary" /> Academic Snapshot
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <StatCard title="Presence Rate" value={`${Math.round((studentAttendance?.filter(a => a.status === 'Present').length || 0) / (studentAttendance?.length || 1) * 100)}%`} label="Personal History" icon={<PieChart />} color="bg-zinc-950/40 border-white/5" iconColor="text-green-500" />
                  <StatCard title="Financial Status" value={studentFee?.[0]?.status || 'Unpaid'} label={currentMonth} icon={<Wallet />} color="bg-zinc-950/40 border-white/5" iconColor="text-primary" />
                </div>
              </section>

              <section className="space-y-6">
                <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Clock className="text-primary" /> Recent Registry
                </h2>
                <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] overflow-hidden">
                  <div className="p-0">
                    {studentAttendance?.length ? (
                      <div className="divide-y divide-white/5">
                        {studentAttendance.map(a => (
                          <div key={a.id} className="p-6 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <Calendar size={18} className="text-primary opacity-40" />
                              <p className="text-xs font-black uppercase text-white tracking-widest">{a.date}</p>
                            </div>
                            <Badge className={cn(
                              "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl",
                              a.status === 'Present' ? "bg-green-600/10 text-green-500 border-green-600/20" : 
                              a.status === 'Late' ? "bg-amber-600/10 text-amber-500 border-amber-600/20" :
                              "bg-primary/10 text-primary border-primary/20"
                            )}>{a.status}</Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-12 text-center opacity-20">
                        <Activity size={48} className="mx-auto mb-4" />
                        <p className="text-[10px] font-black uppercase tracking-widest">No recent records found</p>
                      </div>
                    )}
                  </div>
                </Card>
              </section>
            </div>

            <div className="space-y-8">
              <section className="space-y-6">
                <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                  <Megaphone className="text-primary" /> Latest Notices
                </h2>
                <div className="space-y-4">
                  {recentNotices?.map(notice => (
                    <Card key={notice.id} className="bg-zinc-950/40 border-white/5 rounded-3xl p-6">
                      <p className="text-[8px] font-black uppercase text-primary tracking-widest mb-2">{notice.date}</p>
                      <h3 className="text-sm font-black text-white uppercase italic mb-2">{notice.title}</h3>
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{notice.content}</p>
                    </Card>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* --- PARENT DASHBOARD --- */}
        {isParent && (
          <div className="space-y-12">
            <section className="space-y-6">
              <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                <Heart className="text-primary" /> Family Stewardship
              </h2>
              
              {!profileData?.studentIds?.length && !loadingChildren ? (
                <Card className="bg-primary/10 border-primary/20 rounded-[3rem] p-12 text-center flex flex-col items-center gap-6">
                  <LinkIcon className="text-primary" size={64} />
                  <div className="space-y-2">
                    <h3 className="text-2xl font-black text-white uppercase italic tracking-tighter">No Linked Scholars</h3>
                    <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest max-w-md mx-auto leading-relaxed">
                      Your identity is not yet bound to a scholar registry. Contact the Head Administrator to link your guardian profile.
                    </p>
                  </div>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {childrenList?.map(child => {
                    const childAttendance = childrenAttendance?.filter(a => a.studentId === child.id) || [];
                    const presentCount = childAttendance.filter(a => a.status === 'Present').length;
                    const absentCount = childAttendance.filter(a => a.status === 'Absent').length;
                    const attendanceRate = childAttendance.length > 0 ? Math.round((presentCount / childAttendance.length) * 100) : 0;
                    
                    const childFee = childrenFees?.find(f => f.studentId === child.id);
                    const paidAmount = childFee?.amountPaid || 0;
                    const balance = Math.max(0, BASE_FEE - paidAmount);
                    const status = childFee?.status || 'Unpaid';

                    return (
                      <Card key={child.id} className="bg-zinc-950/60 border-white/5 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
                        <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                          <div className="flex items-center gap-6">
                            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center text-primary border border-primary/20">
                              <GraduationCap size={32} />
                            </div>
                            <div>
                              <CardTitle className="text-2xl font-black text-white italic uppercase tracking-tighter">{child.name}</CardTitle>
                              <CardDescription className="text-[10px] font-black uppercase text-primary tracking-widest">Roll ID: {child.rollNumber}</CardDescription>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="p-10 space-y-10">
                          <div className="space-y-4">
                            <h4 className="text-[10px] font-black uppercase text-white tracking-widest flex items-center gap-2">
                              <Activity size={14} className="text-primary" /> Presence Registry
                            </h4>
                            <div className="grid grid-cols-3 gap-4">
                              <div className="p-4 bg-white/5 rounded-2xl text-center">
                                <p className="text-[8px] font-black text-muted-foreground uppercase mb-1">Present</p>
                                <p className="text-xl font-black text-green-500">{presentCount}</p>
                              </div>
                              <div className="p-4 bg-white/5 rounded-2xl text-center">
                                <p className="text-[8px] font-black text-muted-foreground uppercase mb-1">Absent</p>
                                <p className="text-xl font-black text-primary">{absentCount}</p>
                              </div>
                              <div className="p-4 bg-primary rounded-2xl text-center shadow-lg shadow-primary/20">
                                <p className="text-[8px] font-black text-white/70 uppercase mb-1">Rate</p>
                                <p className="text-xl font-black text-white">{attendanceRate}%</p>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-4">
                            <h4 className="text-[10px] font-black uppercase text-white tracking-widest flex items-center gap-2">
                              <Wallet size={14} className="text-primary" /> Financial Registry
                            </h4>
                            <div className="grid grid-cols-2 gap-4">
                              <div className="p-6 bg-white/5 rounded-2xl border border-white/5">
                                <p className="text-[8px] font-black text-muted-foreground uppercase mb-1">Settled</p>
                                <p className="text-2xl font-black text-white italic">₹{paidAmount}</p>
                                <Badge className={cn(
                                  "mt-4 border-none text-[8px] font-black uppercase",
                                  status === 'Paid' ? "bg-green-600/10 text-green-500" : "bg-primary/10 text-primary"
                                )}>
                                  {childFee ? status : 'Awaiting Ledger Sync'}
                                </Badge>
                              </div>
                              <div className="p-6 bg-white/5 rounded-2xl border border-white/5">
                                <p className="text-[8px] font-black text-muted-foreground uppercase mb-1">Balance</p>
                                <p className="text-2xl font-black text-primary italic">₹{balance}</p>
                                <p className="text-[8px] font-black uppercase text-muted-foreground mt-4 opacity-40">Due: {currentMonth}</p>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-4 pt-6 border-t border-white/5">
                            <p className="text-[9px] font-black uppercase text-muted-foreground tracking-widest italic">Recent Handshakes</p>
                            <div className="space-y-3">
                              {childAttendance.slice(0, 3).map(a => (
                                <div key={a.id} className="flex items-center justify-between opacity-70">
                                  <span className="text-[10px] font-black uppercase text-white tracking-tighter">{a.date}</span>
                                  <span className={cn(
                                    "text-[9px] font-black uppercase",
                                    a.status === 'Present' ? "text-green-500" : 
                                    a.status === 'Late' ? "text-amber-500" : "text-primary"
                                  )}>{a.status}</span>
                                </div>
                              ))}
                              {!childAttendance.length && <p className="text-[10px] font-black uppercase text-muted-foreground/30">No presence data logged</p>}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* --- COMMON NOTICES --- */}
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg md:text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
              <Megaphone className="text-primary" /> Institutional Feeds
            </h2>
            <Link href="/notices" className="text-[10px] font-black uppercase text-primary hover:underline tracking-widest">View All</Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {recentNotices?.map(notice => (
              <Card key={notice.id} className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-6 hover:bg-white/5 transition-colors cursor-pointer group">
                <div className="flex justify-between items-start mb-4">
                  <Badge className="bg-primary/10 text-primary border-primary/20 text-[8px] uppercase font-black px-3 py-1 rounded-xl">Broadcast</Badge>
                  <span className="text-[9px] font-black text-muted-foreground uppercase opacity-40">{notice.date}</span>
                </div>
                <h3 className="font-black text-white uppercase italic text-lg mb-2 group-hover:text-primary transition-colors">{notice.title}</h3>
                <p className="text-[11px] text-muted-foreground font-medium line-clamp-2 leading-relaxed">{notice.content}</p>
              </Card>
            ))}
            {!recentNotices?.length && <p className="text-muted-foreground text-[10px] font-black uppercase tracking-widest opacity-20">No recent announcements</p>}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden transition-all hover:scale-[1.02] active:scale-95 duration-300", color)}>
      <CardContent className="p-6 md:p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-3 rounded-xl bg-white/5", iconColor || "text-white")}>
            {icon}
          </div>
          <p className="text-[8px] font-black uppercase tracking-widest opacity-50 italic">{label}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[9px] font-black uppercase tracking-widest opacity-70">{title}</p>
          <p className="text-3xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function GenderStatCard({ title, total, present, absent, late, gender }: { title: string, total: number, present: number, absent: number, late: number, gender: 'Male' | 'Female' }) {
  return (
    <Card className="bg-zinc-950/60 border-white/5 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
      <CardHeader className="p-8 border-b border-white/5 bg-white/2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-black text-white italic uppercase tracking-tight flex items-center gap-4">
            <Activity className={cn("text-primary", gender === 'Female' ? "text-pink-500" : "text-blue-500")} size={20} /> 
            {title}
          </CardTitle>
          <Badge variant="outline" className="border-white/10 text-[9px] uppercase font-black px-4 rounded-xl">
            {total} Total
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="p-8">
        <div className="grid grid-cols-3 gap-6">
          <div className="space-y-2 text-center">
            <p className="text-[8px] font-black uppercase text-green-500 tracking-widest">Present</p>
            <p className="text-3xl font-black text-white italic">{present}</p>
          </div>
          <div className="space-y-2 text-center border-x border-white/5">
            <p className="text-[8px] font-black uppercase text-primary tracking-widest">Absent</p>
            <p className="text-3xl font-black text-white italic">{absent}</p>
          </div>
          <div className="space-y-2 text-center">
            <p className="text-[8px] font-black uppercase text-amber-500 tracking-widest">Late</p>
            <p className="text-3xl font-black text-white italic">{late}</p>
          </div>
        </div>
        <div className="mt-8 pt-8 border-t border-white/5 flex items-center justify-between">
           <p className="text-[9px] font-black uppercase text-muted-foreground tracking-widest italic opacity-40">Presence Integrity Registry</p>
           <Badge className={cn(
             "font-black text-[10px] uppercase",
             gender === 'Female' ? "bg-pink-600/10 text-pink-500" : "bg-blue-600/10 text-blue-500"
           )}>{gender}</Badge>
        </div>
      </CardContent>
    </Card>
  );
}
