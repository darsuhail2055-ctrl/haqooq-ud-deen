
'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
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
  Calendar, Filter, Search, CheckCircle2, ShieldAlert, PieChart, Users,
  Trash2, Edit
} from 'lucide-react';
import { collection, doc, writeBatch, query, where, orderBy, limit, deleteDoc, updateDoc } from 'firebase/firestore';
import { User, Student, FeeTransaction } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const isMounted = useRef(true);
  
  const [viewMode, setViewMode] = useState<'ledger' | 'history'>('ledger');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localChanges, setLocalChanges] = useState<Record<string, number>>({});
  const [selectedDate] = useState(() => new Date());
  const monthId = format(selectedDate, 'yyyy-MM');
  const monthName = format(selectedDate, 'MMMM yyyy');

  // History Filters
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [historyGenderFilter, setHistoryGenderFilter] = useState<string>('ALL');
  const [historySearchTerm, setHistorySearchTerm] = useState<string>('');
  const [historyDateFilter, setHistoryDateFilter] = useState<string>('');

  // Admin Edit State
  const [editingTx, setEditingTx] = useState<FeeTransaction | null>(null);
  const [editAmount, setEditAmount] = useState<string>('');
  const [editStatus, setEditStatus] = useState<string>('');

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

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
    if (!db || !profile || !isMounted.current) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent || isStudent) {
      const ids = isStudent ? [user?.uid || ''] : (profile.studentIds || []);
      if (ids.length === 0) return null;
      return query(studentsRef, where('id', 'in', ids));
    }
    return null;
  }, [db, !!profile, isStaff, isStudent, isParent, user?.uid, profile?.studentIds]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  const historyQuery = useMemoFirebase(() => {
    if (!db || !profile || !isMounted.current) return null;
    const histRef = collection(db, 'feeHistory');
    if (isStaff) return query(histRef, orderBy('timestamp', 'desc'), limit(200));
    const ids = isStudent ? [user?.uid || ''] : (profile.studentIds || []);
    if (ids.length === 0) return null;
    // Requires index: studentId + timestamp
    return query(histRef, where('studentId', 'in', ids), orderBy('timestamp', 'desc'), limit(100));
  }, [db, !!profile, isStaff, isParent, isStudent, user?.uid, profile?.studentIds]);

  const { data: historyRecords, loading: historyLoading } = useCollection<FeeTransaction>(historyQuery);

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

  const stats = useMemo(() => {
    const s = {
      totalAssigned: 0,
      totalPaid: 0,
      totalPending: 0,
      paidCount: 0,
      unpaidCount: 0,
      partialCount: 0,
      boysPaid: 0,
      girlsPaid: 0,
      boysPending: 0,
      girlsPending: 0,
    };
    if (!students) return s;

    students.forEach(st => {
      const paid = ledgerMap[st.id]?.paid || 0;
      const assigned = st.totalFee || 0;
      const pending = Math.max(0, assigned - paid);
      const isFull = assigned > 0 && paid >= assigned;

      s.totalAssigned += assigned;
      s.totalPaid += paid;
      s.totalPending += pending;

      if (isFull) s.paidCount++;
      else if (paid > 0) s.partialCount++;
      else s.unpaidCount++;

      if (st.gender === 'Male') {
        s.boysPaid += paid;
        s.boysPending += pending;
      } else {
        s.girlsPaid += paid;
        s.girlsPending += pending;
      }
    });

    return s;
  }, [students, ledgerMap]);

  const filteredHistory = useMemo(() => {
    if (!historyRecords) return [];
    return historyRecords.filter(tx => {
      const matchesStatus = historyStatusFilter === 'ALL' || tx.status === historyStatusFilter;
      const matchesGender = !isStaff || (historyGenderFilter === 'ALL' || tx.gender === historyGenderFilter);
      const matchesSearch = !historySearchTerm || 
                           tx.studentName?.toLowerCase().includes(historySearchTerm.toLowerCase()) ||
                           tx.rollNumber?.toLowerCase().includes(historySearchTerm.toLowerCase());
      const matchesDate = !historyDateFilter || tx.date === historyDateFilter.split('-').reverse().join('/');
      return matchesStatus && matchesGender && matchesSearch && matchesDate;
    });
  }, [historyRecords, historyStatusFilter, historyGenderFilter, historySearchTerm, historyDateFilter, isStaff]);

  const handleUpdateLocal = (studentId: string, value: number) => {
    if (!isStaff) return;
    setLocalChanges(prev => ({ ...prev, [studentId]: value }));
  };

  const handleBulkSync = async () => {
    if (!db || !isStaff || !students || !profile) return;
    setBulkSaving(true);
    const batch = writeBatch(db);
    const now = new Date();
    const timestamp = now.toISOString();

    Object.entries(localChanges).forEach(([studentId, additionalAmount]) => {
      if (additionalAmount <= 0) return;
      const student = students.find(s => s.id === studentId);
      if (!student) return;

      const txId = `tx_${Date.now()}_${studentId}`;
      const docRef = doc(db, 'feeHistory', txId);
      const currentPaidInLedger = ledgerMap[studentId]?.paid || 0;
      const totalAfterThis = currentPaidInLedger + additionalAmount;
      const assigned = student.totalFee || 0;
      
      const transaction: FeeTransaction = {
        id: txId,
        studentId: studentId,
        studentName: student.name,
        rollNumber: student.rollNumber,
        className: student.className,
        gender: student.gender || 'Male',
        feeAmount: assigned,
        amountPaid: additionalAmount,
        remainingFee: Math.max(0, assigned - totalAfterThis),
        status: totalAfterThis >= assigned ? 'Paid' : 'Partial',
        date: format(now, 'dd/MM/yyyy'),
        time: format(now, 'HH:mm'),
        timestamp: timestamp,
        recordedBy: profile.id,
        recordedByName: profile.name,
        monthId: monthId,
        monthName: monthName,
        createdAt: timestamp,
        validFrom: format(now, 'dd/MM/yyyy'),
        validTo: format(now, 'dd/MM/yyyy')
      };
      batch.set(docRef, transaction);
    });

    try {
      await batch.commit();
      toast({ title: "Ledger Synchronized" });
      setLocalChanges({});
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      if (isMounted.current) setBulkSaving(false);
    }
  };

  const handleUpdateTransaction = async () => {
    if (!db || !isHeadAdmin || !editingTx) return;
    try {
      const amount = parseFloat(editAmount);
      await updateDoc(doc(db, 'feeHistory', editingTx.id), {
        amountPaid: amount,
        status: editStatus,
        updatedBy: profile?.id,
        updatedByName: profile?.name,
        updatedAt: new Date().toISOString()
      });
      toast({ title: "Ledger Adjusted" });
      setEditingTx(null);
    } catch (err) {
      toast({ variant: "destructive", title: "Adjustment Failed" });
    }
  };

  const handleDeleteTransaction = async (txId: string) => {
    if (!db || !isHeadAdmin) return;
    try {
      await deleteDoc(doc(db, 'feeHistory', txId));
      toast({ title: "Transaction Purged" });
    } catch (e) {
      toast({ variant: "destructive", title: "Delete Failed" });
    }
  };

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
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter leading-none">Financial Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">INSTITUTIONAL SETTLEMENT & AUDIT</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
             {isStaff && (
               <Button variant={viewMode === 'ledger' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", viewMode === 'ledger' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('ledger')}>
                 <ClipboardList size={16} className="mr-2" /> Collection Ledger
               </Button>
             )}
             <Button variant={viewMode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", (viewMode === 'history' || !isStaff) ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('history')}>
               <History size={16} className="mr-2" /> Audit Trail
             </Button>
          </div>
        </div>

        {!isStaff ? (
           <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatCard title="Total Obligation" value={`₹${stats.totalAssigned}`} label={monthName} icon={<IndianRupee />} color="bg-zinc-950" iconColor="text-primary" />
              <StatCard title="Amount Paid" value={`₹${stats.totalPaid}`} label="Verified Registry" icon={<Wallet />} color="bg-zinc-950" iconColor="text-green-500" />
              <StatCard title="Pending Balance" value={`₹${stats.totalPending}`} label="Action Required" icon={<TrendingUp />} color="bg-primary text-white" iconColor="text-white" />
              <StatCard title="Settlement Status" value={stats.totalPending === 0 ? "Paid" : "Pending"} label={`${stats.paidCount} Cycles Cleared`} icon={<CheckCircle2 />} color="bg-zinc-950" iconColor="text-blue-500" />
           </div>
        ) : viewMode === 'ledger' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <StatCard title="Boys Collection" value={`₹${stats.boysPaid}`} label="Male Registry" icon={<Users />} color="bg-zinc-950" iconColor="text-blue-500" />
            <StatCard title="Boys Pending" value={`₹${stats.boysPending}`} label="Male Debt" icon={<TrendingUp />} color="bg-zinc-950" iconColor="text-blue-300" />
            <StatCard title="Girls Collection" value={`₹${stats.girlsPaid}`} label="Female Registry" icon={<Users />} color="bg-zinc-950" iconColor="text-pink-500" />
            <StatCard title="Girls Pending" value={`₹${stats.girlsPending}`} label="Female Debt" icon={<TrendingUp />} color="bg-zinc-950" iconColor="text-pink-300" />
          </div>
        )}

        {viewMode === 'ledger' && isStaff ? (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
               <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                  <ClipboardList className="text-primary" size={24} /> {monthName} Registry
               </CardTitle>
               <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] px-10 text-white shadow-2xl shadow-primary/40">
                 {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                 Synchronize Cycle
               </Button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Assigned Fee</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Cycle Paid</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Status</TableHead>
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {studentsLoading ? (
                      <TableRow><TableCell colSpan={5} className="py-24 text-center"><Loader2 className="animate-spin mx-auto text-primary" /></TableCell></TableRow>
                    ) : students?.map((s) => {
                        const paid = ledgerMap[s.id]?.paid || 0;
                        const assigned = s.totalFee || 0;
                        const isFull = assigned > 0 && paid >= assigned;
                        return (
                          <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber}</p>
                            </TableCell>
                            <TableCell><p className="font-black text-white italic text-lg">₹{assigned}</p></TableCell>
                            <TableCell><p className="font-black text-primary italic text-lg">₹{paid}</p></TableCell>
                            <TableCell>
                               <Badge className={cn("font-black uppercase text-[9px] px-3 py-1 rounded-xl border-none", isFull ? "bg-green-600" : paid > 0 ? "bg-amber-600" : "bg-primary/20 text-primary")}>
                                  {isFull ? "Paid" : paid > 0 ? "Partial" : "Unpaid"}
                               </Badge>
                            </TableCell>
                            <TableCell className="px-10 text-right">
                              {!isFull && (
                                <Input 
                                  type="number" 
                                  placeholder="Add..." 
                                  className="w-24 h-10 ml-auto bg-white/5 border-white/10 text-white font-black text-xs rounded-xl"
                                  value={localChanges[s.id] || ''}
                                  onChange={(e) => handleUpdateLocal(s.id, parseFloat(e.target.value))}
                                />
                              )}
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
                           <SelectItem value="Paid">Paid Only</SelectItem>
                           <SelectItem value="Partial">Partial Only</SelectItem>
                           <SelectItem value="Unpaid">Unpaid Only</SelectItem>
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
                  <div className="relative w-64">
                     <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                     <Input 
                        placeholder="Search scholar..." 
                        value={historySearchTerm} 
                        onChange={(e) => setHistorySearchTerm(e.target.value)} 
                        className="h-10 pl-10 bg-white/5 border-white/10 rounded-xl text-white font-black text-[9px] uppercase"
                     />
                  </div>
               </Card>
             )}

             <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
              <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                <CardTitle className="flex items-center gap-4 text-white font-black uppercase italic text-xl">
                  <PieChart className="text-primary" size={24} /> Demographic Audit Trail
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {historyLoading ? (
                  <div className="flex flex-col items-center justify-center py-24 gap-4">
                    <Loader2 className="animate-spin text-primary" size={40} />
                    <p className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Retrieving Registry History...</p>
                  </div>
                ) : historyRecords && historyRecords.length > 0 ? (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Temporal Data</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                          {isHeadAdmin && <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground text-right">Admin</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.map((tx) => (
                          <TableRow key={tx.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{tx.date}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">{tx.monthName} • {tx.time}</p>
                            </TableCell>
                            <TableCell>
                               <p className="font-black text-white uppercase italic text-sm">{tx.studentName}</p>
                               <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {tx.rollNumber}</p>
                            </TableCell>
                            <TableCell><p className="font-black text-white text-lg">₹{tx.amountPaid}</p></TableCell>
                            <TableCell className="text-center">
                               <Badge className={cn("font-black uppercase text-[8px] px-3 py-1 rounded-xl border-none", tx.status === 'Paid' ? "bg-green-600" : tx.status === 'Partial' ? "bg-amber-600" : "bg-primary")}>{tx.status}</Badge>
                            </TableCell>
                            {isHeadAdmin && (
                              <TableCell className="px-10 text-right">
                                <div className="flex justify-end gap-2">
                                  <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl" onClick={() => { setEditingTx(tx); setEditAmount(tx.amountPaid.toString()); setEditStatus(tx.status); }}>
                                    <Edit size={16} />
                                  </Button>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl"><Trash2 size={16} /></Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent className="bg-zinc-950 border-white/10 text-white rounded-3xl">
                                      <AlertDialogHeader>
                                        <AlertDialogTitle className="text-xl font-black uppercase italic">Purge Transaction?</AlertDialogTitle>
                                        <AlertDialogDescription className="text-xs font-bold uppercase text-muted-foreground">This will permanently erase this financial record from the ledger. This action is irreversible.</AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel className="bg-white/5 border-none text-white rounded-xl">Abort</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handleDeleteTransaction(tx.id)} className="bg-primary text-white rounded-xl">Confirm Purge</AlertDialogAction>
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

      <Dialog open={!!editingTx} onOpenChange={(open) => !open && setEditingTx(null)}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Adjust Financial Record</DialogTitle>
          </DialogHeader>
          <div className="py-8 space-y-6">
            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground">Scholar Identity</Label>
              <p className="text-lg font-black uppercase italic text-white">{editingTx?.studentName}</p>
            </div>
            <div className="grid grid-cols-2 gap-6">
               <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground">Amount Paid (₹)</Label>
                  <Input type="number" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="h-14 bg-white/5 border-white/10 rounded-2xl font-black" />
               </div>
               <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground">Registry Status</Label>
                  <Select value={editStatus} onValueChange={setEditStatus}>
                    <SelectTrigger className="h-14 bg-white/5 border-white/10 rounded-2xl font-bold">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-white/10 text-white">
                      <SelectItem value="Paid">Paid</SelectItem>
                      <SelectItem value="Partial">Partial</SelectItem>
                      <SelectItem value="Unpaid">Unpaid</SelectItem>
                    </SelectContent>
                  </Select>
               </div>
            </div>
          </div>
          <DialogFooter className="gap-4">
            <Button variant="ghost" onClick={() => setEditingTx(null)} className="font-black uppercase text-[10px] text-white">Abort</Button>
            <Button onClick={handleUpdateTransaction} className="bg-primary px-10 h-14 rounded-2xl font-black uppercase text-[10px] text-white">Confirm Adjustment</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
