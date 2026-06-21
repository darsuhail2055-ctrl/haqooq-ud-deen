
"use client"

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CalendarIcon, Loader2, PieChart, ShieldAlert, RefreshCw, CheckCircle2, LogOut, LayoutDashboard } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { collection, doc, setDoc, query, where } from 'firebase/firestore';
import { Student, AttendanceRecord, User } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { signOut } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function AttendancePage() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [date, setDate] = useState<Date>(new Date());
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Authentication Guard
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

  const role = profileData?.role;
  const isStaff = role === 'PRIMARY_ADMIN' || role === 'SUB_ADMIN' || role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
      router.push('/');
    }
  };

  const handleReSync = () => {
    setRetryCount(prev => prev + 1);
    toast({ title: "Re-Syncing...", description: "Re-establishing institutional registry handshake." });
  };

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profileData || !role) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent && profileData.studentIds?.length) {
      return query(studentsRef, where('id', 'in', profileData.studentIds));
    }
    if (isStudent && user?.uid) {
      return query(studentsRef, where('id', '==', user.uid));
    }
    return null;
  }, [db, !!profileData, role, isStaff, isParent, isStudent, user?.uid]);
  
  const { data: students, loading: loadingStudents } = useCollection<Student>(studentsQuery);

  const dateString = format(date, "yyyy-MM-dd");
  
  const recordsQuery = useMemoFirebase(() => {
    if (!db || !profileData || !role || !user?.uid) return null;
    const attendanceRef = collection(db, 'attendance');
    const baseQuery = query(attendanceRef, where('date', '==', dateString));
    if (isStaff) return baseQuery;
    if (isParent && profileData.studentIds?.length) {
      return query(baseQuery, where('studentId', 'in', profileData.studentIds));
    }
    if (isStudent) {
      return query(baseQuery, where('studentId', '==', user.uid));
    }
    return null;
  }, [db, !!profileData, role, dateString, isStaff, isParent, isStudent, user?.uid]);
  
  const { data: records } = useCollection<AttendanceRecord>(recordsQuery);

  useEffect(() => {
    if (records) {
      const map: Record<string, string> = {};
      records.forEach(r => {
        map[r.studentId] = r.status;
      });
      setAttendance(map);
    } else {
      setAttendance({});
    }
  }, [records]);

  const stats = useMemo(() => {
    const present = Object.values(attendance).filter(v => v === 'Present').length;
    const absent = Object.values(attendance).filter(v => v === 'Absent').length;
    const late = Object.values(attendance).filter(v => v === 'Late').length;
    const total = students?.length || 0;
    return { present, absent, late, pending: Math.max(0, total - (present + absent + late)) };
  }, [attendance, students]);

  const handleStatusChange = (studentId: string, status: string) => {
    if (!isStaff) return;
    setAttendance(prev => ({ ...prev, [studentId]: status }));
  };

  const handleSaveAttendance = () => {
    if (!db || !isStaff) return;
    setSaving(true);
    
    const time = format(new Date(), "HH:mm");
    const promises = Object.entries(attendance).map(([studentId, status]) => {
      const id = `${dateString}_${studentId}`;
      const docRef = doc(db, 'attendance', id);
      const data = { studentId, date: dateString, time, status };
      
      return setDoc(docRef, data, { merge: true })
        .catch(async (err) => {
          errorEmitter.emit('permission-error', new FirestorePermissionError({
            path: docRef.path,
            operation: 'write',
            requestResourceData: data,
          }));
          throw err;
        });
    });

    Promise.all(promises)
      .then(() => {
        toast({ title: "Registry Updated", description: `Presence records for ${format(date, "PPP")} synchronized.` });
      })
      .catch(() => {})
      .finally(() => setSaving(false));
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen space-y-6 bg-black text-white p-8 text-center">
        <Loader2 className="animate-spin text-primary" size={40} />
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest animate-pulse italic text-primary">Syncing Registry Identity...</p>
          <p className="text-[9px] text-muted-foreground uppercase font-bold tracking-tight opacity-40">Initial handshakes are critical for security</p>
        </div>
        <div className="flex flex-col gap-2 w-full max-w-xs pt-8">
           <Button variant="outline" className="h-10 border-white/10 text-white rounded-xl uppercase font-black text-[9px] tracking-widest" onClick={handleReSync}>
             <RefreshCw size={14} className="mr-2" /> Re-Sync Session
           </Button>
           <Button variant="ghost" className="h-10 text-white/40 hover:text-white rounded-xl uppercase font-black text-[9px] tracking-widest" onClick={handleLogout}>
             <LogOut size={14} className="mr-2" /> Sign Out
           </Button>
        </div>
      </div>
    );
  }

  if (!user) return null; 

  if (!profileData) {
    return (
      <div className="flex flex-col items-center justify-center h-screen p-8 text-center bg-black">
        <ShieldAlert className="text-primary mb-6 animate-pulse" size={64} />
        <h2 className="text-3xl font-black text-white uppercase italic tracking-tighter">Access Desynchronized</h2>
        <p className="text-muted-foreground uppercase font-bold text-[10px] tracking-widest mt-2">Institutional profile record not found</p>
        <div className="flex flex-col gap-3 w-full max-w-xs mt-10">
          <Button asChild className="bg-primary text-white font-black uppercase tracking-widest text-[10px] h-14 rounded-2xl shadow-xl shadow-primary/20">
            <Link href="/dashboard"><LayoutDashboard className="mr-2" size={18} /> Visit Dashboard for Repair</Link>
          </Button>
          <Button variant="outline" className="border-white/10 text-white font-black uppercase tracking-widest text-[10px] h-14 rounded-2xl" onClick={handleLogout}>
            <LogOut className="mr-2" size={18} /> Exit Session
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Presence Registry</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Daily Institutional Monitoring Suite</p>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="w-[240px] justify-start text-left font-black border-white/5 text-[10px] tracking-widest text-white h-11 rounded-xl bg-white/5 uppercase">
                <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                {date ? format(date, "PPP") : <span>Select Date</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-black border-white/10" align="end">
              <Calendar mode="single" selected={date} onSelect={(d) => d && setDate(d)} initialFocus className="bg-black text-white" />
            </PopoverContent>
          </Popover>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatMiniCard label="Present" value={stats.present} color="text-green-600" />
          <StatMiniCard label="Absent" value={stats.absent} color="text-primary" />
          <StatMiniCard label="Late" value={stats.late} color="text-amber-600" />
          <StatMiniCard label="Pending" value={stats.pending} color="text-muted-foreground" />
        </div>

        <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-3xl overflow-hidden">
          <CardHeader className="border-b border-white/5 bg-white/2">
            <CardTitle className="flex items-center gap-3 text-white font-black uppercase italic tracking-tight text-lg">
              <PieChart size={24} className="text-primary" />
              {isStaff ? "Status Dispatch" : "Personal Presence Log"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {loadingStudents ? (
              <div className="flex justify-center py-24 text-white"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-white/5">
                      <TableRow className="border-white/5">
                        <TableHead className="text-muted-foreground font-black uppercase tracking-widest text-[10px]">Student Identity</TableHead>
                        <TableHead className="text-muted-foreground font-black uppercase tracking-widest text-[10px]">Roll ID</TableHead>
                        <TableHead className="text-muted-foreground font-black uppercase tracking-widest text-[10px]">Registry Status</TableHead>
                        {isStaff && <TableHead className="text-right text-muted-foreground font-black uppercase tracking-widest text-[10px]">Dispatch Command</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {students?.map((student) => (
                        <TableRow key={student.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="font-black text-white uppercase text-xs italic">{student.name}</TableCell>
                          <TableCell className="font-mono text-muted-foreground text-[10px] tracking-tighter">{student.rollNumber}</TableCell>
                          <TableCell>
                            {attendance[student.id] ? (
                              <Badge className={cn(
                                "font-black text-white uppercase tracking-widest text-[9px] px-3 py-1 rounded-lg",
                                attendance[student.id] === 'Present' && "bg-green-600",
                                attendance[student.id] === 'Absent' && "bg-primary",
                                attendance[student.id] === 'Late' && "bg-amber-600"
                              )}>
                                {attendance[student.id]}
                              </Badge>
                            ) : <span className="text-muted-foreground/30 text-[10px] uppercase font-black tracking-widest">Awaiting Log</span>}
                          </TableCell>
                          {isStaff && (
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                {['Present', 'Absent', 'Late'].map((s) => (
                                  <Button 
                                    key={s}
                                    size="sm" 
                                    variant={attendance[student.id] === s ? 'default' : 'outline'}
                                    className={cn(
                                      "w-8 h-8 p-0 rounded-lg border-white/5 font-black uppercase text-[10px]",
                                      attendance[student.id] === s && s === 'Present' && "bg-green-600 text-white",
                                      attendance[student.id] === s && s === 'Absent' && "bg-primary text-white",
                                      attendance[student.id] === s && s === 'Late' && "bg-amber-600 text-white"
                                    )}
                                    onClick={() => handleStatusChange(student.id, s)}
                                  >
                                    {s[0]}
                                  </Button>
                                ))}
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {isStaff && (students?.length || 0) > 0 && (
                  <div className="p-8 border-t border-white/5 flex justify-end">
                    <Button onClick={handleSaveAttendance} disabled={saving} className="bg-primary hover:bg-primary/90 font-black px-12 h-14 rounded-2xl uppercase tracking-[0.2em] text-[10px] text-white shadow-xl shadow-primary/20">
                      {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : <CheckCircle2 size={16} className="mr-2" />}
                      Sync Daily Registry
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}

function StatMiniCard({ label, value, color }: { label: string, value: number, color: string }) {
  return (
    <Card className="border-white/5 bg-zinc-900 shadow-xl rounded-2xl overflow-hidden">
      <CardContent className="p-6 flex items-center justify-between">
        <div className="space-y-1">
          <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest opacity-60">{label}</span>
          <p className={cn("text-3xl font-black italic tracking-tighter", color)}>{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}
