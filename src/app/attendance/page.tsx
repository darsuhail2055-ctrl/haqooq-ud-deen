'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CalendarIcon, Loader2, PieChart, History, Users, Search, CheckCircle2, ChevronLeft, ChevronRight, FileText, User, Clock, Edit2, X, Trash2 } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { format, addMonths, subMonths, addYears, subYears } from 'date-fns';
import { cn } from '@/lib/utils';
import { collection, doc, setDoc, query, where, deleteDoc, orderBy, limit, updateDoc } from 'firebase/firestore';
import { Student, AttendanceRecord, User as UserType, NotificationRecord } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function AttendancePage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
  const [date, setDate] = useState<Date>(new Date());
  const [historyPeriod, setHistoryPeriod] = useState<Date>(new Date());
  const [historyFilterType, setHistoryFilterType] = useState<'day' | 'month' | 'year' | 'all'>('month');
  
  const [attendance, setAttendance] = useState<Record<string, string>>({});
  const [markTimes, setMarkTimes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [mode, setMode] = useState<'marking' | 'history'>('marking');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Present' | 'Absent' | 'Late'>('ALL');
  const [historyGenderFilter, setHistoryGenderFilter] = useState<'ALL' | 'Male' | 'Female'>('ALL');

  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<'Present' | 'Absent' | 'Late' | null>(null);
  const [updatingRecord, setUpdatingRecord] = useState(false);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, loading: profileLoading } = useDoc<UserType>(profileRef);

  const role = profile?.role;
  const isStaff = role === 'PRIMARY_ADMIN' || role === 'TEACHER';
  const isAdmin = role === 'PRIMARY_ADMIN';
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
    if (!db || !profile) return null;
    const attRef = collection(db, 'attendance');
    
    if (mode === 'marking') {
      let q = query(attRef, where('date', '==', dateStr));
      if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
      if (isStudent && user?.uid) q = query(q, where('studentId', '==', user?.uid));
      return q;
    } else {
      let q = query(attRef);
      if (historyFilterType === 'day') q = query(q, where('date', '==', format(historyPeriod, "yyyy-MM-dd")));
      else if (historyFilterType === 'month') q = query(q, where('month', '==', format(historyPeriod, "yyyy-MM")));
      else if (historyFilterType === 'year') q = query(q, where('year', '==', format(historyPeriod, "yyyy")));
      q = query(q, orderBy('date', 'desc'));
      if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
      if (isStudent && user?.uid) q = query(q, where('studentId', '==', user?.uid));
      return query(q, limit(1000));
    }
  }, [db, !!profile, dateStr, historyPeriod, historyFilterType, mode, isStaff, isParent, isStudent, user?.uid]);
  
  const { data: records, loading: loadingRecords } = useCollection<AttendanceRecord>(recordsQuery);

  useEffect(() => {
    if (mode === 'marking') {
      const map: Record<string, string> = {};
      records?.forEach(r => { if (r.studentId) map[r.studentId] = r.status; });
      setAttendance(map);
    }
  }, [records, mode]);

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const nameMatch = (s.name || '').toLowerCase().includes(searchTerm.toLowerCase());
      const rollMatch = (s.rollNumber || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchesSearch = nameMatch || rollMatch;
      if (activeTab === 'all') return matchesSearch;
      if (activeTab === 'boys') return matchesSearch && s.gender === 'Male';
      if (activeTab === 'girls') return matchesSearch && s.gender === 'Female';
      return matchesSearch;
    });
  }, [students, activeTab, searchTerm]);

  const filteredHistory = useMemo(() => {
    if (!records) return [];
    return records.filter(r => {
      const nameMatch = (r.studentName || '').toLowerCase().includes(historySearch.toLowerCase());
      const rollMatch = (r.rollNumber || '').toLowerCase().includes(historySearch.toLowerCase());
      const matchesSearch = nameMatch || rollMatch;
      const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
      const matchesGender = historyGenderFilter === 'ALL' || (r.gender || 'Male') === historyGenderFilter;
      return matchesSearch && matchesStatus && matchesGender;
    });
  }, [records, historySearch, statusFilter, historyGenderFilter]);

  const handleMarkAttendance = (studentId: string, status: 'Present' | 'Absent' | 'Late') => {
    setAttendance(prev => ({ ...prev, [studentId]: status }));
    if (!markTimes[studentId]) setMarkTimes(prev => ({ ...prev, [studentId]: new Date().toISOString() }));
  };

  const handleSave = () => {
    if (!db || !isStaff || !profile) return;
    setSaving(true);
    
    const dayName = format(date, "EEEE");
    const monthStr = format(date, "yyyy-MM");
    const yearStr = format(date, "yyyy");

    const promises = Object.entries(attendance).map(([studentId, status]) => {
      const student = students?.find(s => s.id === studentId);
      if (!student) return Promise.resolve();

      const existingRecord = records?.find(r => r.studentId === studentId);
      if (existingRecord && existingRecord.status === status) return Promise.resolve();

      const docId = existingRecord?.id || `${dateStr}_${studentId}`;
      const docRef = doc(db, 'attendance', docId);
      
      const now = new Date();
      const sessionMarkTime = markTimes[studentId] ? new Date(markTimes[studentId]) : now;

      const data: Partial<AttendanceRecord> = {
        status: status as any,
        updatedAt: now.toISOString(),
        updatedBy: profile.id,
        updatedByName: profile.name,
      };

      if (!existingRecord) {
        data.id = docId;
        data.studentId = studentId;
        data.studentName = student.name;
        data.rollNumber = student.rollNumber;
        data.className = student.className;
        data.gender = student.gender;
        data.date = dateStr;
        data.day = dayName;
        data.month = monthStr;
        data.year = yearStr;
        data.time = format(sessionMarkTime, "HH:mm");
        data.markedBy = profile.id;
        data.markedByName = profile.name;
        data.createdAt = sessionMarkTime.toISOString();
      }
      
      return setDoc(docRef, data, { merge: true }).then(() => {
        if (student.parentId) {
          const notifId = `notif_${Date.now()}_${studentId}`;
          const notifData: NotificationRecord = {
            id: notifId,
            recipientId: student.parentId,
            title: `Attendance Update: ${student.name}`,
            body: `Your child ${student.name} was marked ${status} for ${dateStr}.`,
            type: 'ATTENDANCE',
            studentId: studentId,
            timestamp: new Date().toISOString(),
            isRead: false
          };
          setDoc(doc(db, 'notifications', notifId), notifData);
        }
      }).catch(async () => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: data,
        }));
      });
    });

    Promise.all(promises).then(() => {
      toast({ title: "Registry Synchronized", description: "Presence records saved and parents notified." });
      setMarkTimes({});
    }).finally(() => setSaving(false));
  };

  const handleUpdateRecord = async (record: AttendanceRecord) => {
    if (!db || !isStaff || !profile || !editingStatus) return;
    setUpdatingRecord(true);
    const docRef = doc(db, 'attendance', record.id);
    try {
      await updateDoc(docRef, {
        status: editingStatus,
        updatedBy: profile.id,
        updatedByName: profile.name,
        updatedAt: new Date().toISOString()
      });
      toast({ title: "Registry Adjusted" });
      setEditingRecordId(null);
    } catch (err) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({ path: docRef.path, operation: 'update' }));
    } finally {
      setUpdatingRecord(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    if (!db || !isAdmin) return;
    const docRef = doc(db, 'attendance', id);
    try {
      await deleteDoc(docRef);
      toast({ title: "Record Purged" });
    } catch (err) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({ path: docRef.path, operation: 'delete' }));
    }
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Establishing Identity Handshake...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as UserType}>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Presence Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Actual Time Monitoring Enabled</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Button variant={mode === 'marking' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-6", mode === 'marking' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setMode('marking')}>
              <PieChart size={16} className="mr-2" /> Daily Marking
            </Button>
            <Button variant={mode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-6", mode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setMode('history')}>
              <History size={16} className="mr-2" /> History Ledger
            </Button>
          </div>
        </div>

        {mode === 'marking' ? (
          <Tabs defaultValue="all" onValueChange={setActiveTab} className="w-full">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 mb-8">
              <TabsList className="bg-white/5 border border-white/10 h-16 rounded-[1.5rem] p-1 gap-1">
                <TabsTrigger value="all" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">All Scholars</TabsTrigger>
                <TabsTrigger value="boys" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">Boys</TabsTrigger>
                <TabsTrigger value="girls" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">Girls</TabsTrigger>
              </TabsList>
              <div className="relative w-full max-w-md">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                <Input placeholder="Filter identities..." className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
            </div>

            <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-[2.5rem] overflow-hidden backdrop-blur-3xl border border-white/5">
              <CardHeader className="p-8 border-b border-white/5 bg-white/2">
                <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic tracking-tight text-lg">
                  <PieChart size={24} className="text-primary" /> Daily Presence Entry
                </CardTitle>
                <CardDescription className="text-[9px] font-black uppercase tracking-widest opacity-50">Identity registry synchronization for {dateStr}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {loadingStudents ? (
                  <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-8 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Registry Status</TableHead>
                          {isStaff && <TableHead className="text-right px-8 font-black uppercase text-[10px] text-muted-foreground">Record Action</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredStudents.map((s) => (
                          <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-8 py-6">
                              <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                              <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className}</p>
                            </TableCell>
                            <TableCell>
                              {attendance[s.id] ? (
                                <Badge className={cn(
                                  "font-black text-white uppercase tracking-widest text-[9px] px-4 py-1.5 rounded-xl",
                                  attendance[s.id] === 'Present' && "bg-green-600",
                                  attendance[s.id] === 'Absent' && "bg-primary",
                                  attendance[s.id] === 'Late' && "bg-amber-600"
                                )}>{attendance[s.id]}</Badge>
                              ) : <span className="text-muted-foreground/20 text-[10px] uppercase font-black">Awaiting Entry</span>}
                            </TableCell>
                            {isStaff && (
                              <TableCell className="px-8 text-right">
                                <div className="flex justify-end gap-2">
                                  {['Present', 'Absent', 'Late'].map((st) => (
                                    <Button key={st} size="sm" variant={attendance[s.id] === st ? 'default' : 'outline'} className={cn("w-10 h-10 p-0 rounded-xl border-white/10 font-black", attendance[s.id] === st && (st === 'Present' ? "bg-green-600" : st === 'Absent' ? "bg-primary" : "bg-amber-600"))} onClick={() => handleMarkAttendance(s.id, st as any)}>{st[0]}</Button>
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
                {isStaff && filteredStudents.length > 0 && (
                  <div className="p-8 border-t border-white/5 flex justify-end">
                    <Button onClick={handleSave} disabled={saving} className="bg-primary px-12 h-16 rounded-2xl uppercase tracking-[0.2em] text-[10px] text-white shadow-xl shadow-primary/20">
                      {saving ? <Loader2 className="animate-spin mr-2" /> : <CheckCircle2 className="mr-2" size={18} />}
                      Synchronize Registry
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </Tabs>
        ) : (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center gap-6 justify-between bg-zinc-950/60 p-8 rounded-[2rem] border border-white/5">
              <div className="flex items-center gap-2 bg-white/5 p-1 rounded-2xl">
                <Button variant={historyFilterType === 'day' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setHistoryFilterType('day')}>Day</Button>
                <Button variant={historyFilterType === 'month' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setHistoryFilterType('month')}>Month</Button>
                <Button variant={historyFilterType === 'year' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setHistoryFilterType('year')}>Year</Button>
                <Button variant={historyFilterType === 'all' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setHistoryFilterType('all')}>All</Button>
              </div>
              
              <div className="flex items-center gap-4">
                 <Button variant="ghost" size="icon" className="text-primary" onClick={() => setHistoryPeriod(prev => subMonths(prev, 1))}><ChevronLeft /></Button>
                 <span className="text-[11px] font-black uppercase text-white tracking-widest">{format(historyPeriod, historyFilterType === 'month' ? "MMMM yyyy" : "yyyy")}</span>
                 <Button variant="ghost" size="icon" className="text-primary" onClick={() => setHistoryPeriod(prev => addMonths(prev, 1))}><ChevronRight /></Button>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <Select value={historyGenderFilter} onValueChange={(v: any) => setHistoryGenderFilter(v)}>
                  <SelectTrigger className="w-36 h-12 bg-white/5 border-white/10 rounded-xl text-white font-black uppercase text-[9px]">
                    <SelectValue placeholder="Gender" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="ALL">All Genders</SelectItem>
                    <SelectItem value="Male">Boys Only</SelectItem>
                    <SelectItem value="Female">Girls Only</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                  <SelectTrigger className="w-36 h-12 bg-white/5 border-white/10 rounded-xl text-white font-black uppercase text-[9px]">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="ALL">All Status</SelectItem>
                    <SelectItem value="Present">Present</SelectItem>
                    <SelectItem value="Absent">Absent</SelectItem>
                    <SelectItem value="Late">Late</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Card className="border-white/5 bg-zinc-950 shadow-2xl rounded-[2.5rem] overflow-hidden backdrop-blur-3xl border border-white/5">
               <CardHeader className="p-8 border-b border-white/5 bg-white/2">
                <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic tracking-tight text-lg">
                  <FileText size={24} className="text-primary" /> Permanent Presence Ledger
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {loadingRecords ? (
                  <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-8 font-black uppercase text-[10px] text-muted-foreground">Temporal Data</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Status</TableHead>
                          {isStaff && <TableHead className="text-right px-8 font-black uppercase text-[10px] text-muted-foreground">Actions</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.map((r) => (
                          <TableRow key={r.id} className="border-white/5 hover:bg-white/2 transition-colors group">
                            <TableCell className="px-8 py-6">
                              <p className="font-black text-white uppercase italic text-sm">{r.date}</p>
                              <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{r.day} • {r.time}</p>
                            </TableCell>
                            <TableCell>
                              <p className="font-black text-white uppercase italic text-sm">{r.studentName}</p>
                              <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">Roll: {r.rollNumber} • {r.className} ({r.gender || 'M'})</p>
                            </TableCell>
                            <TableCell>
                              {editingRecordId === r.id ? (
                                <Select value={editingStatus || r.status} onValueChange={(v: any) => setEditingStatus(v)}>
                                  <SelectTrigger className="w-32 h-10 bg-white/10 border-white/20 rounded-xl text-white font-black uppercase text-[9px]">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                                    <SelectItem value="Present">Present</SelectItem>
                                    <SelectItem value="Absent">Absent</SelectItem>
                                    <SelectItem value="Late">Late</SelectItem>
                                  </SelectContent>
                                </Select>
                              ) : (
                                <Badge className={cn(
                                  "font-black text-white uppercase tracking-widest text-[9px] px-4 py-1.5 rounded-xl",
                                  r.status === 'Present' && "bg-green-600",
                                  r.status === 'Absent' && "bg-primary",
                                  r.status === 'Late' && "bg-amber-600"
                                )}>{r.status}</Badge>
                              )}
                            </TableCell>
                            {isStaff && (
                              <TableCell className="px-8 text-right">
                                <div className="flex justify-end gap-2">
                                  {editingRecordId === r.id ? (
                                    <>
                                      <Button size="sm" onClick={() => handleUpdateRecord(r)} disabled={updatingRecord} className="h-10 bg-primary text-white rounded-xl px-4 font-black uppercase text-[9px]">
                                        {updatingRecord ? <Loader2 className="animate-spin" /> : 'Update'}
                                      </Button>
                                      <Button size="sm" variant="ghost" onClick={() => setEditingRecordId(null)} className="h-10 text-white rounded-xl px-4 font-black uppercase text-[9px]">Cancel</Button>
                                    </>
                                  ) : (
                                    <>
                                      <Button size="icon" variant="ghost" onClick={() => { setEditingRecordId(r.id); setEditingStatus(r.status); }} className="h-10 w-10 text-muted-foreground hover:text-white rounded-xl"><Edit2 size={16} /></Button>
                                      {isAdmin && (
                                        <AlertDialog>
                                          <AlertDialogTrigger asChild>
                                            <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl"><Trash2 size={16} /></Button>
                                          </AlertDialogTrigger>
                                          <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-2xl text-white">
                                            <AlertDialogHeader>
                                              <AlertDialogTitle className="text-xl font-black uppercase">Purge Record?</AlertDialogTitle>
                                              <AlertDialogDescription className="text-xs font-bold uppercase text-muted-foreground">Permanently remove this entry from the historical ledger?</AlertDialogDescription>
                                            </AlertDialogHeader>
                                            <AlertDialogFooter>
                                              <AlertDialogCancel className="bg-white/5 border-none rounded-xl font-black uppercase text-[9px]">Abort</AlertDialogCancel>
                                              <AlertDialogAction onClick={() => handleDeleteRecord(r.id)} className="bg-primary rounded-xl font-black uppercase text-[9px]">Confirm Purge</AlertDialogAction>
                                            </AlertDialogFooter>
                                          </AlertDialogContent>
                                        </AlertDialog>
                                      )}
                                    </>
                                  )}
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}