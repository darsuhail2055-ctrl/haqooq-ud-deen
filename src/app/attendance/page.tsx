'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CalendarIcon, Loader2, PieChart, RefreshCw, CheckCircle2, LogOut } from 'lucide-react';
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

export default function AttendancePage() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [date, setDate] = useState<Date>(new Date());
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retry]);
  const { data: profile, loading: profileLoading } = useDoc<User>(profileRef);

  const role = profile?.role;
  const isStaff = role === 'PRIMARY_ADMIN' || role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent && profile.studentIds?.length) return query(studentsRef, where('id', 'in', profile.studentIds));
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    return null;
  }, [db, !!profile, isStaff, isParent, isStudent, user?.uid]);
  
  const { data: students, loading: loadingStudents } = useCollection<Student>(studentsQuery);

  const dateStr = format(date, "yyyy-MM-dd");
  const recordsQuery = useMemoFirebase(() => {
    if (!db || !profile || !dateStr) return null;
    const q = query(collection(db, 'attendance'), where('date', '==', dateStr));
    if (isStaff) return q;
    if (isParent && profile.studentIds?.length) return query(q, where('studentId', 'in', profile.studentIds));
    if (isStudent && user?.uid) return query(q, where('studentId', '==', user.uid));
    return null;
  }, [db, !!profile, dateStr, isStaff, isParent, isStudent, user?.uid]);
  
  const { data: records } = useCollection<AttendanceRecord>(recordsQuery);

  useEffect(() => {
    const map: Record<string, string> = {};
    records?.forEach(r => {
      if (r.studentId) map[r.studentId] = r.status;
    });
    setAttendance(map);
  }, [records]);

  const handleSave = () => {
    if (!db || !isStaff) return;
    setSaving(true);
    const time = format(new Date(), "HH:mm");
    const promises = Object.entries(attendance).map(([studentId, status]) => {
      const docId = `${dateStr}_${studentId}`;
      const docRef = doc(db, 'attendance', docId);
      const data = { studentId, date: dateStr, time, status };
      return setDoc(docRef, data, { merge: true }).catch(async () => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: data,
        }));
      });
    });

    Promise.all(promises).then(() => {
      toast({ title: "Registry Synchronized", description: "Presence records updated successfully." });
    }).finally(() => setSaving(false));
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black text-white gap-8 p-10 text-center">
        <Loader2 className="animate-spin text-primary" size={64} />
        <div className="space-y-4">
          <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Syncing Presence Registry...</p>
          <div className="flex flex-col gap-3">
             <Button variant="outline" className="h-12 border-white/10 rounded-2xl uppercase font-black text-[9px]" onClick={() => setRetry(r => r + 1)}>
               <RefreshCw size={14} className="mr-2" /> Re-Sync Session
             </Button>
             <Button variant="ghost" className="h-12 text-muted-foreground rounded-2xl uppercase font-black text-[9px]" onClick={() => signOut(auth!)}>
               <LogOut size={14} className="mr-2" /> Exit Registry
             </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) return null;

  return (
    <DashboardLayout user={profile}>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Presence Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Daily Institutional Monitoring</p>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="w-[240px] justify-start h-12 bg-white/5 border-white/10 rounded-2xl font-black uppercase text-[10px] text-white hover:bg-white/10 transition-all">
                <CalendarIcon className="mr-2 h-4 w-4 text-primary" />
                {format(date, "PPP")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-black border-white/10 shadow-2xl">
              <Calendar mode="single" selected={date} onSelect={(d) => d && setDate(d)} initialFocus className="bg-black text-white" />
            </PopoverContent>
          </Popover>
        </div>

        <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-[2.5rem] overflow-hidden backdrop-blur-3xl">
          <CardHeader className="p-8 border-b border-white/5 bg-white/2">
            <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic tracking-tight text-lg">
              <PieChart size={24} className="text-primary" /> Daily Presence Log
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {loadingStudents ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="text-muted-foreground font-black uppercase text-[10px] tracking-widest px-8">Identity</TableHead>
                      <TableHead className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Registry Status</TableHead>
                      {isStaff && <TableHead className="text-right text-muted-foreground font-black uppercase text-[10px] tracking-widest px-8">Dispatch</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students?.map((s) => (
                      <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                        <TableCell className="px-8 py-6">
                          <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                          <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber}</p>
                        </TableCell>
                        <TableCell>
                          {attendance[s.id] ? (
                            <Badge className={cn(
                              "font-black text-white uppercase tracking-widest text-[9px] px-4 py-1.5 rounded-xl shadow-lg",
                              attendance[s.id] === 'Present' && "bg-green-600 shadow-green-600/20",
                              attendance[s.id] === 'Absent' && "bg-primary shadow-primary/20",
                              attendance[s.id] === 'Late' && "bg-amber-600 shadow-amber-600/20"
                            )}>{attendance[s.id]}</Badge>
                          ) : <span className="text-muted-foreground/20 text-[10px] uppercase font-black">Awaiting Record</span>}
                        </TableCell>
                        {isStaff && (
                          <TableCell className="px-8 text-right">
                            <div className="flex justify-end gap-2">
                              {['Present', 'Absent', 'Late'].map((st) => (
                                <Button 
                                  key={st}
                                  size="sm" 
                                  variant={attendance[s.id] === st ? 'default' : 'outline'}
                                  className={cn(
                                    "w-10 h-10 p-0 rounded-xl border-white/10 font-black transition-all",
                                    attendance[s.id] === st && st === 'Present' && "bg-green-600 text-white shadow-lg shadow-green-600/20",
                                    attendance[s.id] === st && st === 'Absent' && "bg-primary text-white shadow-lg shadow-primary/20",
                                    attendance[s.id] === st && st === 'Late' && "bg-amber-600 text-white shadow-lg shadow-amber-600/20"
                                  )}
                                  onClick={() => isStaff && setAttendance(p => ({ ...p, [s.id]: st }))}
                                >{st[0]}</Button>
                              ))}
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {isStaff && students?.length ? (
              <div className="p-8 border-t border-white/5 flex justify-end">
                <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90 font-black px-12 h-16 rounded-2xl uppercase tracking-[0.2em] text-[10px] text-white shadow-xl shadow-primary/20 transition-all">
                  {saving ? <Loader2 className="animate-spin mr-2" /> : <CheckCircle2 className="mr-2" size={18} />}
                  Synchronize Daily Registry
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}