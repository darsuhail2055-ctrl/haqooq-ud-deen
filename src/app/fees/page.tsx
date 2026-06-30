'use client';

import { useState, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  Loader2, Search, Wallet, Save, TrendingUp, 
  CheckCircle2, IndianRupee, History, ClipboardList, 
  ArrowUpRight, Trash2, Calendar
} from 'lucide-react';
import { collection, doc, writeBatch, query, where, orderBy, limit, deleteDoc } from 'firebase/firestore';
import { User, Student, NotificationRecord, FeeTransaction } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [viewMode, setViewMode] = useState<'ledger' | 'history'>('ledger');
  const [searchTerm, setSearchTerm] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localChanges, setLocalChanges] = useState<Record<string, { totalFee: number, paidFee: number }>>({});
  const [genderFilter, setGenderFilter] = useState<'all' | 'Male' | 'Female'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Paid' | 'Unpaid' | 'Partial'>('all');

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, loading: profileLoading } = useDoc<User>(profileRef);

  const isHeadAdmin = profile?.role === 'PRIMARY_ADMIN';
  const isTeacher = profile?.role === 'TEACHER';
  const isStudent = profile?.role === 'STUDENT';
  const isParent = profile?.role === 'PARENT';
  const isStaff = isHeadAdmin || isTeacher;

  // Active Registry Query
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    if (isParent && profile.studentIds?.length) return query(studentsRef, where('id', 'in', profile.studentIds));
    return null;
  }, [db, !!profile, isStaff, isStudent, isParent, user?.uid]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  // History Query
  const historyQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const histRef = collection(db, 'feeHistory');
    let q = query(histRef, orderBy('timestamp', 'desc'));
    
    if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
    if (isStudent && user?.uid) q = query(q, where('studentId', '==', user.uid));
    
    return query(q, limit(500));
  }, [db, !!profile, isStaff, isParent, isStudent, user?.uid]);

  const { data: historyRecords, loading: historyLoading } = useCollection<FeeTransaction>(historyQuery);

  const handleUpdateLocal = (studentId: string, field: 'totalFee' | 'paidFee', value: number) => {
    if (!isHeadAdmin) return;
    setLocalChanges(prev => {
      const student = students?.find(s => s.id === studentId);
      const current = prev[studentId] || { 
        totalFee: student?.totalFee ?? 0, 
        paidFee: student?.paidFee ?? 0 
      };
      return {
        ...prev,
        [studentId]: { ...current, [field]: value }
      };
    });
  };

  const handleBulkSync = async () => {
    if (!db || !isHeadAdmin || !students || !profile) return;
    setBulkSaving(true);
    const batch = writeBatch(db);
    const now = new Date();
    const timestamp = now.toISOString();

    Object.entries(localChanges).forEach(([studentId, changes]) => {
      const original = students.find(s => s.id === studentId);
      if (!original) return;

      const studentRef = doc(db, 'students', studentId);
      const userRef = doc(db, 'users', studentId);
      
      batch.update(studentRef, { 
        totalFee: changes.totalFee, 
        paidFee: changes.paidFee 
      });
      batch.update(userRef, { 
        totalFee: changes.totalFee, 
        paidFee: changes.paidFee 
      });

      const diff = changes.paidFee - (original.paidFee || 0);
      if (diff > 0) {
        const transId = `tx_${Date.now()}_${studentId}`;
        const transRef = doc(db, 'feeHistory', transId);
        
        const finalTotal = changes.totalFee;
        const finalPaid = changes.paidFee;
        const status = finalPaid >= finalTotal && finalTotal > 0 ? 'Paid' : (finalPaid > 0 ? 'Partial' : 'Unpaid');

        const transaction: FeeTransaction = {
          id: transId,
          studentId: studentId,
          studentName: original.name,
          rollNumber: original.rollNumber,
          className: original.className,
          gender: original.gender,
          amountPaid: diff,
          remainingFee: Math.max(0, finalTotal - finalPaid),
          status: status,
          date: format(now, 'dd/MM/yyyy'),
          time: format(now, 'HH:mm'),
          timestamp: timestamp,
          recordedBy: profile.id,
          recordedByName: profile.name
        };
        batch.set(transRef, transaction);

        if (original.parentId) {
          const notifId = `notif_fee_${Date.now()}_${studentId}`;
          const notifData: NotificationRecord = {
            id: notifId, recipientId: original.parentId, title: 'Fee Payment Received',
            body: `Transaction of ₹${diff} recorded for ${original.name}. Total Paid: ₹${finalPaid}.`,
            type: 'FEE', studentId: studentId, timestamp: timestamp, isRead: false
          };
          batch.set(doc(db, 'notifications', notifId), notifData);
        }
      }
    });

    try {
      await batch.commit();
      toast({ title: "Ledger Synchronized", description: "Audit trail and registry updated." });
      setLocalChanges({});
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setBulkSaving(false);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    if (!db || !isHeadAdmin) return;
    try {
      await deleteDoc(doc(db, 'feeHistory', id));
      toast({ title: "Audit Record Purged" });
    } catch (e) {
      toast({ variant: "destructive", title: "Action Restricted" });
    }
  };

  const stats = useMemo(() => {
    const s = { collected: 0, pending: 0, boysPaid: 0, girlsPaid: 0, boysPending: 0, girlsPending: 0 };
    if (!students) return s;
    students.forEach(student => {
      const changes = localChanges[student.id] || {};
      const total = changes.totalFee !== undefined ? changes.totalFee : (student.totalFee || 0);
      const paid = changes.paidFee !== undefined ? changes.paidFee : (student.paidFee || 0);
      const pending = Math.max(0, total - paid);
      
      s.collected += paid;
      s.pending += pending;

      if (student.gender === 'Male') {
        s.boysPaid += paid;
        s.boysPending += pending;
      } else {
        s.girlsPaid += paid;
        s.girlsPending += pending;
      }
    });
    return s;
  }, [students, localChanges]);

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesGender = genderFilter === 'all' || s.gender === genderFilter;
      return matchesSearch && matchesGender;
    });
  }, [students, searchTerm, genderFilter]);

  const filteredHistory = useMemo(() => {
    if (!historyRecords) return [];
    return historyRecords.filter(tx => {
      const matchesSearch = tx.studentName?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          tx.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesGender = genderFilter === 'all' || tx.gender === genderFilter;
      const matchesStatus = statusFilter === 'all' || tx.status === statusFilter;
      return matchesSearch && matchesGender && matchesStatus;
    });
  }, [historyRecords, searchTerm, genderFilter, statusFilter]);

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Syncing Financial Registry...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12 pb-32">
        <div className="flex flex-col md:flex-row sm:items-center justify-between gap-8">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter leading-none">Financial Command</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">INSTITUTIONAL SETTLEMENT & AUDIT TRAILS</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
             <Button variant={viewMode === 'ledger' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'ledger' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('ledger')}>
               <ClipboardList size={16} className="mr-2" /> Settlement Ledger
             </Button>
             <Button variant={viewMode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('history')}>
               <History size={16} className="mr-2" /> Audit History
             </Button>
          </div>
        </div>

        {/* --- ANALYTICS --- */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 animate-in fade-in duration-700">
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-4 tracking-widest italic flex items-center gap-2"><Wallet size={12} className="text-primary" /> Global Collection</p>
              <p className="text-4xl font-black text-white italic tracking-tighter">₹{stats.collected}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-4 tracking-widest italic flex items-center gap-2"><TrendingUp size={12} className="text-primary" /> Active Debt</p>
              <p className="text-4xl font-black text-primary italic tracking-tighter">₹{stats.pending}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-blue-500 mb-4 tracking-widest italic flex items-center gap-2"><IndianRupee size={12} /> Boys Paid</p>
              <p className="text-3xl font-black text-blue-500 italic tracking-tighter">₹{stats.boysPaid}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-pink-500 mb-4 tracking-widest italic flex items-center gap-2"><IndianRupee size={12} /> Girls Paid</p>
              <p className="text-3xl font-black text-pink-500 italic tracking-tighter">₹{stats.girlsPaid}</p>
           </Card>
        </div>

        {/* --- FILTERS --- */}
        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 shadow-2xl backdrop-blur-3xl">
          <div className="flex flex-wrap items-center gap-8 justify-between">
             <div className="relative w-full sm:w-80">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                <Input placeholder="Filter by identity..." className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl text-sm font-bold text-white" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
             </div>
             <div className="flex flex-wrap items-center gap-4">
                <Select value={genderFilter} onValueChange={(v: any) => setGenderFilter(v)}>
                  <SelectTrigger className="w-32 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[9px] tracking-widest">
                    <SelectValue placeholder="Gender" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="Male">Boys</SelectItem>
                    <SelectItem value="Female">Girls</SelectItem>
                  </SelectContent>
                </Select>
                {viewMode === 'history' && (
                  <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                    <SelectTrigger className="w-36 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[9px] tracking-widest">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-white/10 text-white">
                      <SelectItem value="all">All Status</SelectItem>
                      <SelectItem value="Paid">Settled</SelectItem>
                      <SelectItem value="Unpaid">Unpaid</SelectItem>
                      <SelectItem value="Partial">Partial</SelectItem>
                    </SelectContent>
                  </Select>
                )}
             </div>
          </div>
        </div>

        {viewMode === 'ledger' ? (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
               <div>
                  <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                     <ClipboardList className="text-primary" size={24} /> Registry Settlement Ledger
                  </CardTitle>
                  <CardDescription className="text-[10px] font-bold uppercase tracking-widest opacity-40 mt-2">Adjust assigned fees and record manual collection.</CardDescription>
               </div>
               {isHeadAdmin && (
                 <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] tracking-widest px-10 shadow-2xl shadow-primary/40 text-white hover:bg-primary/90 transition-all">
                   {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                   Synchronize Ledger
                 </Button>
               )}
            </CardHeader>
            <CardContent className="p-0">
              {studentsLoading ? (
                <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-white/5">
                      <TableRow className="border-white/5">
                        <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Total Assigned (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount Paid (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Settlement</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredStudents.map((s) => {
                        const changes = localChanges[s.id] || {};
                        const total = changes.totalFee !== undefined ? changes.totalFee : (s.totalFee || 0);
                        const paid = changes.paidFee !== undefined ? changes.paidFee : (s.paidFee || 0);
                        const status = paid >= total && total > 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');

                        return (
                          <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className} ({s.gender})</p>
                            </TableCell>
                            <TableCell>
                              {isHeadAdmin ? (
                                <div className="space-y-2">
                                   <Label className="text-[8px] font-black uppercase opacity-40">Assigned Cap (₹)</Label>
                                   <Input type="number" value={total} onChange={(e) => handleUpdateLocal(s.id, 'totalFee', Number(e.target.value))} className="h-12 bg-white/5 border-white/10 rounded-xl font-black text-white text-sm w-32" />
                                </div>
                              ) : <p className="font-black text-white italic text-lg">₹{total}</p>}
                            </TableCell>
                            <TableCell>
                              {isHeadAdmin ? (
                                <div className="space-y-2">
                                  <Label className="text-[8px] font-black uppercase opacity-40">Amount Received (₹)</Label>
                                  <Input type="number" value={paid} onChange={(e) => handleUpdateLocal(s.id, 'paidFee', Number(e.target.value))} className="h-12 bg-white/5 border-white/10 rounded-xl font-black text-primary text-sm w-32" />
                                </div>
                              ) : <p className="font-black text-primary italic text-lg">₹{paid}</p>}
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge className={cn(
                                "font-black uppercase text-[9px] px-4 py-2 rounded-xl text-white border-none",
                                status === 'Paid' ? "bg-green-600 shadow-green-600/10" : status === 'Unpaid' ? "bg-primary shadow-primary/10" : "bg-amber-600 shadow-amber-600/10"
                              )}>{status}</Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2">
              <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                <History className="text-primary" size={24} /> Institutional Audit History
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {historyLoading ? (
                <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-white/5">
                      <TableRow className="border-white/5">
                        <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Temporal Data</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount (₹)</TableHead>
                        <TableHead className="text-right px-10 font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredHistory.map((tx) => (
                        <TableRow key={tx.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{tx.date}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">{tx.time}</p>
                          </TableCell>
                          <TableCell>
                            <p className="font-black text-white uppercase italic text-sm">{tx.studentName}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {tx.rollNumber} • {tx.className} ({tx.gender})</p>
                          </TableCell>
                          <TableCell>
                             <div className="flex items-center gap-3">
                                <ArrowUpRight className="text-green-500" size={16} />
                                <div>
                                   <p className="font-black text-white text-lg">₹{tx.amountPaid}</p>
                                   <Badge variant="outline" className="text-[7px] font-black uppercase tracking-tight py-0 border-none px-0 text-amber-500">Bal: ₹{tx.remainingFee}</Badge>
                                </div>
                             </div>
                          </TableCell>
                          <TableCell className="px-10 text-right">
                             {isHeadAdmin && (
                               <AlertDialog>
                                 <AlertDialogTrigger asChild>
                                   <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl hover:bg-primary/5"><Trash2 size={16} /></Button>
                                 </AlertDialogTrigger>
                                 <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2rem] text-white">
                                   <AlertDialogHeader>
                                     <AlertDialogTitle className="text-xl font-black uppercase italic">Purge Audit Record?</AlertDialogTitle>
                                     <AlertDialogDescription className="text-[11px] font-bold uppercase text-muted-foreground mt-4">Permanently remove this entry from the audit trail? Irreversible.</AlertDialogDescription>
                                   </AlertDialogHeader>
                                   <AlertDialogFooter className="mt-8 gap-4">
                                     <AlertDialogCancel className="bg-white/5 border-none rounded-xl font-black h-12 px-6">Abort</AlertDialogCancel>
                                     <AlertDialogAction onClick={() => handleDeleteHistory(tx.id)} className="bg-primary rounded-xl font-black h-12 px-8">Confirm Purge</AlertDialogAction>
                                   </AlertDialogFooter>
                                 </AlertDialogContent>
                               </AlertDialog>
                             )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
