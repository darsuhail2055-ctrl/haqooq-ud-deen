
'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PieChart, History, Search, CheckCircle2, FileText, Trash2, Loader2, Calendar as CalendarIcon, Filter, ShieldAlert, Edit } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { collection, doc, setDoc, query, where, deleteDoc, orderBy, limit, updateDoc, writeBatch } from 'firebase/firestore';
import { Student, AttendanceRecord, User as UserType, NotificationRecord } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

export default function AttendancePage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const isMounted = useRef(true);
  
  const [date] = useState(() => new Date());
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [mode, setMode] = useState<'marking' | 'history'>('marking');

  // History Filters
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [historyGenderFilter, setHistoryGenderFilter] = useState<string>('ALL');
  const [historyDateFilter, setHistoryDateFilter] = useState<string>('');

  // Admin Edit State
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const [editStatus, setEditStatus] = useState<string>('');

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, loading: profileLoading } = useDoc<UserType>(profileRef);

  const role = profile?.role;
  const isStaff = role === 'PRIMARY_ADMIN' || role === 'TEACHER';
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';

  useEffect(() => {
    if (profile && !isStaff) {
      setMode('history');
    }
  }, [profile, isStaff]);

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile || !isMounted.current) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    const ids = isStudent ? [user?.uid || ''] : (profile.studentIds || []);
    if (ids.length === 0) return null;
    return query(studentsRef, where('id', 'in', ids));
  }, [db, !!profile, isStaff, isParent, isStudent, user?.uid, profile?.studentIds]);
  
  const { data: students, loading: loadingStudents } = useCollection<Student>(studentsQuery);

  const dateStr = format(date, "yyyy-MM-dd");
  
  const recordsQuery = useMemoFirebase(() => {
    if (!db || !profile || !isMounted.current) return null;
    const attRef = collection(db, 'attendance');

    if (mode === 'marking' && isStaff) {
      return query(attRef, where('date', '==', dateStr));
    } else {
      if (isParent || isStudent) {
        const ids = isStudent ? [user?.uid || ''] : (profile.studentIds || []);
        if (ids.length === 0) return null;
        return query(attRef, where('studentId', 'in', ids), orderBy('date', 'desc'), limit(100));
      } else if (isStaff) {
        return query(attRef, orderBy('date', 'desc'), limit(200));
      }
      return null;
    }
  }, [db, !!profile, dateStr, mode, isStaff, isParent, isStudent, user?.uid, profile?.studentIds]);
  
  const { data: records, loading: loadingRecords } = useCollection<AttendanceRecord>(recordsQuery);

  useEffect(() => {
    if (mode === 'marking' && isStaff && records && isMounted.current) {
      const map: Record<string, string> = {};
      records.forEach(r => { if (r.studentId) map[r.studentId] = r.status; });
      setAttendance(map);
    }
  }, [records, mode, isStaff]);

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const matchesSearch = (s.name || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (s.rollNumber || '').toLowerCase().includes(searchTerm.toLowerCase());
      if (!isStaff) return matchesSearch; 
      if (activeTab === 'all') return matchesSearch;
      if (activeTab === 'boys') return matchesSearch && s.gender === 'Male';
      if (activeTab === 'girls') return matchesSearch && s.gender === 'Female';
      return matchesSearch;
    });
  }, [students, activeTab, searchTerm, isStaff]);

  const filteredHistory = useMemo(() => {
    if (!records) return [];
    return records.filter(r => {
      const matchesStatus = historyStatusFilter === 'ALL' || r.status === historyStatusFilter;
      const matchesGender = !isStaff || (historyGenderFilter === 'ALL' || r.gender === historyGenderFilter);
      const matchesDate = !historyDateFilter || r.date === historyDateFilter;
      return matchesStatus && matchesGender && matchesDate;
    });
  }, [records, historyStatusFilter, historyGenderFilter, historyDateFilter, isStaff]);

  const handleMarkAttendance = (studentId: string, status: 'Present' | 'Absent' | 'Late') => {
    if (!isStaff) return;
    setAttendance(prev => ({ ...prev, [studentId]: status }));
  };

  const handleSave = async () => {
    if (!db || !isStaff || !profile) return;
    setSaving(true);
    
    const now = new Date();
    const batch = writeBatch(db);

    Object.entries(attendance).forEach(([studentId, status]) => {
      const student = students?.find(s => s.id === studentId);
      if (!student) return;

      const docId = `${dateStr}_${studentId}`;
      const docRef = doc(db, 'attendance', docId);
      
      const attData: AttendanceRecord = {
        id: docId,
        studentId: studentId,
        studentName: student.name,
        rollNumber: student.rollNumber,
        className: student.className,
        gender: student.gender,
        date: dateStr,
        day: format(date, "EEEE"),
        month: format(date, "yyyy-MM"),
        year: format(date, "yyyy"),
        time: format(now, "HH:mm"),
        status: status as any,
        markedBy: profile.id,
        markedByName: profile.name,
        createdAt: now.toISOString(),
      };
      
      batch.set(docRef, attData, { merge: true });

      // Create Parent Notification for Absent or Late
      if ((status === 'Absent' || status === 'Late') && student.parentId) {
        const notifId = `notif_${Date.now()}_${studentId}`;
        const notifRef = doc(db, 'notifications', notifId);
        const notifData: NotificationRecord = {
          id: notifId,
          recipientId: student.parentId,
          title: `Scholar Alert: ${status}`,
          body: `${student.name} has been marked ${status} for today's session (${dateStr}).`,
          type: 'ATTENDANCE',
          studentId: studentId,
          timestamp: now.toISOString(),
          isRead: false
        };
        batch.set(notifRef, notifData);
      }
    });

    try {
      await batch.commit();
      toast({ title: "Registry Synchronized", description: "Parents have been alerted via push handshake." });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Sync Failure' });
    } finally {
      if (isMounted.current) setSaving(false);
    }
  };

  const handleUpdateRecord = async () => {
    if (!db || !isHeadAdmin || !editingRecord) return;
    try {
      await updateDoc(doc(db, 'attendance', editingRecord.id), {
        status: editStatus,
        updatedBy: profile?.id,
        updatedByName: profile?.name,
        updatedAt: new Date().toISOString()
      });
      toast({ title: "Record Adjusted" });
      setEditingRecord(null);
    } catch (err) {
      toast({ variant: "destructive", title: "Adjustment Failed" });
    }
  };

  const handleDeleteRecord = async (id: string) => {
    if (!db || !isHeadAdmin) return;
    try {
      await deleteDoc(doc(db, 'attendance', id));
      toast({ title: "Record Purged" });
    } catch (err) {
      toast({ variant: "destructive", title: "Action Restricted" });
    }
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Establishing Identity Registry...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as UserType}>
      <div className="space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter leading-none">Presence Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">INSTITUTIONAL POPULATION MONITORING</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isStaff && (
              <Button variant={mode === 'marking' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", mode === 'marking' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setMode('marking')}>
                <PieChart size={16} className="mr-2" /> Daily Marking
              </Button>
            )}
            <Button variant={mode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", mode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setMode('history')}>
              <History size={16} className="mr-2" /> Presence History
            </Button>
          </div>
        </div>

        {mode === 'marking' && isStaff ? (
          <div className="space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full lg:w-auto">
                <TabsList className="bg-white/5 border border-white/10 h-16 rounded-[1.5rem] p-1 flex gap-1">
                  <TabsTrigger value="all" className="rounded-2xl px-8 font-black uppercase text-[10px]">All Scholars</TabsTrigger>
                  <TabsTrigger value="boys" className="rounded-2xl px-8 font-black uppercase text-[10px]">Boys</TabsTrigger>
                  <TabsTrigger value="girls" className="rounded-2xl px-8 font-black uppercase text-[10px]">Girls</TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="relative w-full max-md">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                <Input placeholder="Filter by name or roll..." className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-bold text-xs" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
            </div>
            <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
              <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic text-xl">
                  <PieChart size={24} className="text-primary" /> Daily Presence Entry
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
                          <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Status</TableHead>
                          <TableHead className="text-right px-10 font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredStudents.map((s) => (
                          <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className}</p>
                            </TableCell>
                            <TableCell>
                              {attendance[s.id] ? (
                                <Badge className={cn("font-black text-white uppercase text-[9px] px-4 py-1.5 rounded-xl border-none", attendance[s.id] === 'Present' && "bg-green-600", attendance[s.id] === 'Absent' && "bg-primary", attendance[s.id] === 'Late' && "bg-amber-600")}>{attendance[s.id]}</Badge>
                              ) : <span className="text-muted-foreground/20 text-[9px] uppercase font-black italic">Awaiting Registry</span>}
                            </TableCell>
                            <TableCell className="px-10 text-right">
                              <div className="flex justify-end gap-2">
                                {['Present', 'Absent', 'Late'].map((st) => (
                                  <button key={st} onClick={() => handleMarkAttendance(s.id, st as any)} className={cn("w-10 h-10 rounded-xl border border-white/10 font-black text-[10px] transition-all", attendance[s.id] === st ? (st === 'Present' ? "bg-green-600 text-white" : st === 'Absent' ? "bg-primary text-white" : "bg-amber-600 text-white") : "bg-white/5 text-muted-foreground hover:bg-white/10")}>{st[0]}</button>
                                ))}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {filteredStudents.length > 0 && (
                  <div className="p-10 border-t border-white/5 flex justify-end">
                    <Button onClick={handleSave} disabled={saving} className="bg-primary px-12 h-16 rounded-2xl uppercase text-[10px] font-black text-white shadow-2xl shadow-primary/40">
                      {saving ? <Loader2 className="animate-spin mr-2" /> : <CheckCircle2 className="mr-2" size={18} />}
                      Synchronize Registry
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="space-y-8 animate-in fade-in duration-500">
             {isStaff && (
               <Card className="bg-zinc-950/60 p-6 rounded-[2rem] border border-white/5 flex flex-wrap items-center gap-6">
                  <div className="flex items-center gap-3">
                     <Filter size={16} className="text-primary" />
                     <span className="text-[10px] font-black uppercase text-muted-foreground">Audit Filters:</span>
                  </div>
                  <div className="w-48">
                     <Select value={historyStatusFilter} onValueChange={setHistoryStatusFilter}>
                        <SelectTrigger className="h-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px] uppercase">
                           <SelectValue placeholder="Status" />
                        </SelectTrigger>
                        <SelectContent className="bg-zinc-900 border-white/10 text-white font-black uppercase text-[9px]">
                           <SelectItem value="ALL">All Status</SelectItem>
                           <SelectItem value="Present">Present Only</SelectItem>
                           <SelectItem value="Absent">Absent Only</SelectItem>
                           <SelectItem value="Late">Late Only</SelectItem>
                        </SelectContent>
                     </Select>
                  </div>
                  <div className="w-48">
                    <Select value={historyGenderFilter} onValueChange={setHistoryGenderFilter}>
                        <SelectTrigger className="h-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px] uppercase">
                          <SelectValue placeholder="Gender" />
                        </SelectTrigger>
                        <SelectContent className="bg-zinc-900 border-white/10 text-white font-black uppercase text-[9px]">
                          <SelectItem value="ALL">All Genders</SelectItem>
                          <SelectItem value="Male">Boys Only</SelectItem>
                          <SelectItem value="Female">Girls Only</SelectItem>
                        </SelectContent>
                    </Select>
                  </div>
                  <div className="relative">
                     <CalendarIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
                     <Input type="date" value={historyDateFilter} onChange={(e) => setHistoryDateFilter(e.target.value)} className="h-10 pl-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px] w-48" />
                  </div>
               </Card>
             )}

             <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
               <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic text-xl">
                  <FileText size={24} className="text-primary" /> {isStudent ? 'My Attendance Ledger' : isParent ? 'Child Presence History' : 'Institutional Presence Ledger'}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {loadingRecords ? (
                  <div className="flex flex-col items-center justify-center py-24 gap-4">
                    <Loader2 className="animate-spin text-primary" size={40} />
                    <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Retrieving Temporal Records...</p>
                  </div>
                ) : records && records.length > 0 ? (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Temporal Data</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Status</TableHead>
                          {isHeadAdmin && <TableHead className="text-right px-10 font-black uppercase text-[10px] text-muted-foreground">Admin</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.map((r) => (
                          <TableRow key={r.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{r.date}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">{r.day} • {r.time}</p>
                            </TableCell>
                            <TableCell>
                              <p className="font-black text-white uppercase italic text-sm">{r.studentName}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {r.rollNumber}</p>
                            </TableCell>
                            <TableCell>
                              <Badge className={cn("font-black text-white uppercase text-[9px] px-4 py-1.5 rounded-xl border-none shadow-md", r.status === 'Present' && "bg-green-600", r.status === 'Absent' && "bg-primary", r.status === 'Late' && "bg-amber-600")}>{r.status}</Badge>
                            </TableCell>
                            {isHeadAdmin && (
                              <TableCell className="px-10 text-right">
                                <div className="flex justify-end gap-2">
                                  <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl" onClick={() => { setEditingRecord(r); setEditStatus(r.status); }}>
                                    <Edit size={16} />
                                  </Button>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl"><Trash2 size={16} /></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent className="bg-zinc-950 border-white/10 text-white rounded-3xl">
                                      <AlertDialogHeader>
                                        <AlertDialogTitle className="text-xl font-black uppercase italic">Purge Record?</AlertDialogTitle>
                                        <AlertDialogDescription className="text-xs font-bold uppercase text-muted-foreground">Erase this temporal presence entry? Irreversible.</AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel className="bg-white/5 border-none text-white rounded-xl">Abort</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handleDeleteRecord(r.id)} className="bg-primary text-white rounded-xl">Confirm Purge</AlertDialogAction>
                                      </AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="py-32 flex flex-col items-center justify-center text-center px-6 gap-6">
                    <ShieldAlert className="text-white/5" size={80} />
                    <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-30 italic">Registry Empty or Handshake Pending</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Admin Edit Dialog */}
      <Dialog open={!!editingRecord} onOpenChange={(open) => !open && setEditingRecord(null)}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Adjust Presence Status</DialogTitle>
          </DialogHeader>
          <div className="py-8 space-y-6">
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground">Scholar Identity</Label>
              <p className="text-lg font-black uppercase italic text-white">{editingRecord?.studentName}</p>
            </div>
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground">Registry Status</Label>
              <Select value={editStatus} onValueChange={setEditStatus}>
                <SelectTrigger className="h-14 bg-white/5 border-white/10 rounded-2xl font-bold">
                  <SelectValue placeholder="Select Status" />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-white/10 text-white">
                  <SelectItem value="Present">Present</SelectItem>
                  <SelectItem value="Absent">Absent</SelectItem>
                  <SelectItem value="Late">Late</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-4">
            <Button variant="ghost" onClick={() => setEditingRecord(null)} className="font-black uppercase text-[10px] text-white">Abort</Button>
            <Button onClick={handleUpdateRecord} className="bg-primary px-10 h-14 rounded-2xl font-black uppercase text-[10px] text-white">Confirm Adjustment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
