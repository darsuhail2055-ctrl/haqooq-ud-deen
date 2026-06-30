'use client';

import { useState, useMemo, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  Loader2, Wallet, Save, TrendingUp, 
  IndianRupee, History, ClipboardList, 
  ArrowUpRight, Calendar, Filter, Trash2, Search, CheckCircle2, ShieldAlert
} from 'lucide-react';
import { collection, doc, writeBatch, query, where, orderBy, limit, deleteDoc } from 'firebase/firestore';
import { User, Student, FeeTransaction } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
  const [viewMode, setViewMode] = useState<'ledger' | 'history'>('ledger');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localChanges, setLocalChanges] = useState<Record<string, number>>({});

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const monthId = format(selectedDate, 'yyyy-MM');
  const monthName = format(selectedDate, 'MMMM yyyy');

  // History Filters
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [historyStudentFilter, setHistoryStudentFilter] = useState<string>('');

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

  useEffect(() => {
    if (profile && !isStaff) {
      setViewMode('history');
    }
  }, [profile, isStaff]);

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    if (isParent && profile.studentIds?.length) return query(studentsRef, where('id', 'in', profile.studentIds));
    return null;
  }, [db, profile?.id, profile?.role, profile?.studentIds, isStaff, isStudent, isParent, user?.uid]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  const monthlyHistoryQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const histRef = collection(db, 'feeHistory');
    
    // Logic Hardening: Strictly block non-staff queries if no linked scholars detected
    if (isParent && (!profile.studentIds || profile.studentIds.length === 0)) return null;
    if (isStudent && !user?.uid) return null;

    let q = query(histRef, orderBy('timestamp', 'desc'));
    if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
    if (isStudent && user?.uid) q = query(q, where('studentId', '==', user.uid));
    
    if (!isStaff && !isParent && !isStudent) return null;
    return query(q, limit(100));
  }, [db, profile?.id, profile?.role, profile?.studentIds, isStaff, isParent, isStudent, user?.uid]);

  const { data: historyRecords, loading: historyLoading } = useCollection<FeeTransaction>(monthlyHistoryQuery);

  // Debug Query Payload
  useEffect(() => {
    if (!historyLoading && historyRecords) {
      console.log(`🛡️ [Financial Audit] History Items Synced: ${historyRecords.length}`);
    }
  }, [historyLoading, historyRecords]);

  // Optimized Grouped Data for Ledger
  const ledgerMap = useMemo(() => {
    const map: Record<string, { paid: number, transactions: FeeTransaction[] }> = {};
    if (!historyRecords) return map;
    
    historyRecords.forEach(r => {
      if (r.monthId !== monthId) return;
      if (!map[r.studentId]) map[r.studentId] = { paid: 0, transactions: [] };
      map[r.studentId].paid += r.amountPaid;
      map[r.studentId].transactions.push(r);
    });
    return map;
  }, [historyRecords, monthId]);

  const handleUpdateLocal = (studentId: string, value: number) => {
    if (!isHeadAdmin) return;
    setLocalChanges(prev => ({ ...prev, [studentId]: value }));
  };

  const handleBulkSync = async () => {
    if (!db || !isHeadAdmin || !students || !profile) return;
    setBulkSaving(true);
    const batch = writeBatch(db);
    const now = new Date();
    const timestamp = now.toISOString();
    const startDate = startOfMonth(selectedDate).toISOString();
    const endDate = endOfMonth(selectedDate).toISOString();

    Object.entries(localChanges).forEach(([studentId, additionalAmount]) => {
      if (additionalAmount <= 0) return;

      const student = students.find(s => s.id === studentId);
      if (!student) return;

      const currentMonthPaidTotal = ledgerMap[studentId]?.paid || 0;
      const newMonthPaidTotal = currentMonthPaidTotal + additionalAmount;
      const totalAssigned = student.totalFee || 0;
      
      const status = newMonthPaidTotal >= totalAssigned && totalAssigned > 0 ? 'Settled' : (newMonthPaidTotal > 0 ? 'Partial' : 'Unpaid');
      
      const txId = `tx_${Date.now()}_${studentId}`;
      const docRef = doc(db, 'feeHistory', txId);

      const transaction: FeeTransaction = {
        id: txId,
        studentId: studentId,
        studentName: student.name,
        rollNumber: student.rollNumber,
        className: student.className,
        gender: student.gender,
        feeAmount: totalAssigned,
        amountPaid: additionalAmount,
        remainingFee: Math.max(0, totalAssigned - newMonthPaidTotal),
        status: status,
        date: format(now, 'dd/MM/yyyy'),
        time: format(now, 'HH:mm'),
        timestamp: timestamp,
        recordedBy: profile.id,
        recordedByName: profile.name,
        monthId: monthId,
        monthName: monthName,
        monthStartDate: startDate,
        monthEndDate: endDate,
        validFrom: format(startOfMonth(selectedDate), 'dd/MM/yyyy'),
        validTo: format(endOfMonth(selectedDate), 'dd/MM/yyyy'),
        createdAt: timestamp
      };

      batch.set(docRef, transaction);

      const studentRef = doc(db, 'students', studentId);
      const userRef = doc(db, 'users', studentId);
      const newGlobalPaid = (student.paidFee || 0) + additionalAmount;
      batch.update(studentRef, { paidFee: newGlobalPaid });
      batch.update(userRef, { paidFee: newGlobalPaid });

      if (student.parentId) {
        const notifId = `notif_fee_${Date.now()}_${studentId}`;
        batch.set(doc(db, 'notifications', notifId), {
          id: notifId, recipientId: student.parentId, title: `Financial Update: ${monthName}`,
          body: `Institutional payment of ₹${additionalAmount} received for ${student.name}. Status: ${status}.`,
          type: 'FEE', studentId: studentId, timestamp: timestamp, isRead: false
        });
      }
    });

    try {
      await batch.commit();
      toast({ title: "Audit Trail Synchronized", description: "Monthly settlement registry updated permanently." });
      setLocalChanges({});
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setBulkSaving(false);
    }
  };

  const filteredHistory = useMemo(() => {
    if (!historyRecords) return [];
    return historyRecords.filter(tx => {
      const matchesStatus = historyStatusFilter === 'ALL' || tx.status === historyStatusFilter;
      const matchesStudent = !historyStudentFilter || tx.studentName?.toLowerCase().includes(historyStudentFilter.toLowerCase());
      return matchesStatus && matchesStudent;
    });
  }, [historyRecords, historyStatusFilter, historyStudentFilter]);

  const monthlyStats = useMemo(() => {
    const s = { collected: 0, pending: 0, settledCount: 0 };
    if (!students) return s;
    students.forEach(st => {
      const paid = ledgerMap[st.id]?.paid || 0;
      const assigned = st.totalFee || 0;
      s.collected += paid;
      s.pending += Math.max(0, assigned - paid);
      if (paid >= assigned && assigned > 0) s.settledCount++;
    });
    return s;
  }, [students, ledgerMap]);

  const handleDeleteHistory = async (id: string) => {
    if (!db || !isHeadAdmin) return;
    try {
      await deleteDoc(doc(db, 'feeHistory', id));
      toast({ title: "Transaction Purged" });
    } catch (err) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({ path: `/feeHistory/${id}`, operation: 'delete' }));
    }
  };

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Establishing Financial Ledger...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12 pb-32">
        <div className="flex flex-col md:flex-row sm:items-center justify-between gap-8">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter leading-none">Financial Ledger</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">TEMPORAL VALIDITY & SETTLEMENT</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
             {isStaff && (
               <Button variant={viewMode === 'ledger' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'ledger' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('ledger')}>
                 <ClipboardList size={16} className="mr-2" /> Active Ledger
               </Button>
             )}
             <Button variant={viewMode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('history')}>
               <History size={16} className="mr-2" /> Payment History
             </Button>
          </div>
        </div>

        {viewMode === 'ledger' && isStaff && (
          <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 shadow-2xl flex flex-col md:flex-row items-center justify-between gap-8 animate-in slide-in-from-top-4">
             <div className="flex items-center gap-6">
                <div className="p-4 bg-primary/10 rounded-2xl text-primary"><Calendar size={24} /></div>
                <div>
                   <p className="text-[9px] font-black uppercase text-muted-foreground tracking-widest">Active Billing Cycle</p>
                   <h2 className="text-2xl font-black text-white uppercase italic">{monthName}</h2>
                </div>
             </div>
             <Select value={monthId} onValueChange={(v) => setSelectedDate(new Date(v + '-01'))}>
                <SelectTrigger className="w-48 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[10px] tracking-widest">
                  <SelectValue placeholder="Select Month" />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-white/10 text-white">
                   {Array.from({length: 12}).map((_, i) => {
                      const d = new Date(new Date().getFullYear(), i, 1);
                      const mId = format(d, 'yyyy-MM');
                      return <SelectItem key={mId} value={mId}>{format(d, 'MMMM yyyy')}</SelectItem>
                   })}
                </SelectContent>
             </Select>
          </div>
        )}

        {isStaff && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-in fade-in">
             <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
                <p className="text-[9px] font-black uppercase text-muted-foreground mb-4 tracking-widest italic flex items-center gap-2"><Wallet size={12} className="text-primary" /> Monthly Collection</p>
                <p className="text-4xl font-black text-white italic tracking-tighter">₹{monthlyStats.collected}</p>
             </Card>
             <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
                <p className="text-[9px] font-black uppercase text-primary mb-4 tracking-widest italic flex items-center gap-2"><TrendingUp size={12} /> Pending Revenue</p>
                <p className="text-4xl font-black text-primary italic tracking-tighter">₹{monthlyStats.pending}</p>
             </Card>
             <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
                <p className="text-[9px] font-black uppercase text-green-500 mb-4 tracking-widest italic flex items-center gap-2"><CheckCircle2 size={12} /> Settled Scholars</p>
                <p className="text-4xl font-black text-green-500 italic tracking-tighter">{monthlyStats.settledCount}</p>
             </Card>
          </div>
        )}

        {viewMode === 'ledger' && isStaff ? (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
               <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                  <ClipboardList className="text-primary" size={24} /> {monthName} Settlement Ledger
               </CardTitle>
               {isHeadAdmin && (
                 <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] px-10 shadow-2xl shadow-primary/40 text-white">
                   {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                   Synchronize Monthly Ledger
                 </Button>
               )}
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Monthly Cap</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount Paid</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students?.map((s) => {
                      const paid = ledgerMap[s.id]?.paid || 0;
                      const assigned = s.totalFee || 0;
                      const status = paid >= assigned && assigned > 0 ? 'Settled' : (paid > 0 ? 'Partial' : 'Unpaid');
                      
                      return (
                        <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber}</p>
                          </TableCell>
                          <TableCell><p className="font-black text-white italic text-lg">₹{assigned}</p></TableCell>
                          <TableCell><p className={cn("font-black italic text-lg", paid >= assigned ? "text-green-500" : "text-primary")}>₹{paid}</p></TableCell>
                          <TableCell>
                             {isHeadAdmin && (
                               <div className="flex items-center gap-3">
                                  <Input type="number" placeholder="Add..." value={localChanges[s.id] || ''} onChange={(e) => handleUpdateLocal(s.id, Number(e.target.value))} className="h-10 bg-white/5 border-white/10 rounded-xl font-black text-white text-xs w-20" />
                                  <span className="text-[8px] font-black uppercase text-muted-foreground">ADD</span>
                               </div>
                             )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className={cn("font-black uppercase text-[9px] px-3 py-1.5 rounded-xl border-none", status === 'Settled' ? "bg-green-600" : status === 'Partial' ? "bg-amber-600" : "bg-primary")}>{status}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8 animate-in fade-in duration-500">
             <Card className="bg-zinc-950/60 p-6 rounded-[2rem] border border-white/5 flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-3">
                   <Filter size={16} className="text-primary" />
                   <span className="text-[10px] font-black uppercase text-muted-foreground">Filters:</span>
                </div>
                <div className="w-48">
                   <Select value={historyStatusFilter} onValueChange={setHistoryStatusFilter}>
                      <SelectTrigger className="h-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px] uppercase">
                         <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent className="bg-zinc-900 border-white/10 text-white font-black uppercase text-[9px]">
                         <SelectItem value="ALL">All Status</SelectItem>
                         <SelectItem value="Settled">Settled</SelectItem>
                         <SelectItem value="Partial">Partial</SelectItem>
                         <SelectItem value="Unpaid">Unpaid</SelectItem>
                      </SelectContent>
                   </Select>
                </div>
                {!isStudent && (
                  <div className="relative flex-1 max-w-sm">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
                    <Input 
                        placeholder="Filter scholar name..." 
                        value={historyStudentFilter} 
                        onChange={(e) => setHistoryStudentFilter(e.target.value)}
                        className="h-10 pl-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px]"
                    />
                  </div>
                )}
                <Button variant="ghost" onClick={() => { setHistoryStatusFilter('ALL'); setHistoryStudentFilter(''); }} className="text-[9px] font-black uppercase text-primary h-10 hover:bg-primary/10">Reset Filters</Button>
             </Card>

             <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
              <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                  <History className="text-primary" size={24} /> {isStudent ? 'My Audit History' : isParent ? 'Scholar Audit History' : 'Institutional Audit Trail'}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {historyLoading ? (
                  <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
                ) : historyRecords && historyRecords.length > 0 ? (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Temporal Data</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Validity Period</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount (₹)</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                          {isHeadAdmin && <TableHead className="text-right px-10 font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>}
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
                              <p className="font-black text-primary uppercase text-[10px] mb-1">{tx.monthName}</p>
                            </TableCell>
                            <TableCell>
                              <p className="font-black text-white uppercase italic text-sm">{tx.studentName}</p>
                            </TableCell>
                            <TableCell>
                               <div className="flex items-center gap-3">
                                  <ArrowUpRight className="text-green-500" size={16} />
                                  <p className="font-black text-white text-lg">₹{tx.amountPaid}</p>
                               </div>
                            </TableCell>
                            <TableCell className="text-center">
                               <Badge className={cn("font-black uppercase text-[9px] px-3 py-1.5 rounded-xl border-none", tx.status === 'Settled' ? "bg-green-600" : tx.status === 'Partial' ? "bg-amber-600" : "bg-primary")}>{tx.status}</Badge>
                            </TableCell>
                            {isHeadAdmin && (
                              <TableCell className="px-10 text-right">
                                 <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                       <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-primary rounded-xl h-10 w-10">
                                          <Trash2 size={16} />
                                       </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent className="bg-zinc-950 border-white/10 text-white rounded-3xl">
                                       <AlertDialogHeader>
                                          <AlertDialogTitle className="text-xl font-black uppercase italic">Purge Transaction?</AlertDialogTitle>
                                          <AlertDialogDescription className="text-xs font-bold uppercase text-muted-foreground">Irreversible action. Remove this financial record from the permanent audit trail?</AlertDialogDescription>
                                       </AlertDialogHeader>
                                       <AlertDialogFooter>
                                          <AlertDialogCancel className="bg-white/5 border-none text-white rounded-xl">Abort</AlertDialogCancel>
                                          <AlertDialogAction onClick={() => handleDeleteHistory(tx.id)} className="bg-primary text-white rounded-xl">Confirm Purge</AlertDialogAction>
                                       </AlertDialogFooter>
                                    </AlertDialogContent>
                                 </AlertDialog>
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
                    <div className="space-y-2">
                       <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-30 italic">Registry Empty or Filtering Restricted</p>
                       {(isParent && (!profile?.studentIds || profile.studentIds.length === 0)) && (
                         <p className="text-[9px] font-bold uppercase text-primary animate-pulse">Identity not associated with any scholars.</p>
                       )}
                    </div>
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
