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

  // Students Query with Strict Handshake Guard
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isParent) {
      if (!profile.studentIds || profile.studentIds.length === 0) return null;
      return query(studentsRef, where('id', 'in', profile.studentIds));
    }
    if (isStudent) return query(studentsRef, where('id', '==', user?.uid));
    return null;
  }, [db, profile?.id, profile?.role, profile?.studentIds, isStaff, isStudent, isParent, user?.uid]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  // History Query with Strict Handshake Guard
  const monthlyHistoryQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const histRef = collection(db, 'feeHistory');
    
    let q = query(histRef, orderBy('timestamp', 'desc'));
    
    if (isParent) {
      if (!profile.studentIds || profile.studentIds.length === 0) return null;
      q = query(q, where('studentId', 'in', profile.studentIds));
    } else if (isStudent) {
      if (!user?.uid) return null;
      q = query(q, where('studentId', '==', user.uid));
    }
    
    if (!isStaff && !isParent && !isStudent) return null;
    return query(q, limit(100));
  }, [db, profile?.id, profile?.role, profile?.studentIds, isStaff, isParent, isStudent, user?.uid]);

  const { data: historyRecords, loading: historyLoading } = useCollection<FeeTransaction>(monthlyHistoryQuery);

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

    Object.entries(localChanges).forEach(([studentId, additionalAmount]) => {
      if (additionalAmount <= 0) return;
      const student = students.find(s => s.id === studentId);
      if (!student) return;

      const txId = `tx_${Date.now()}_${studentId}`;
      const docRef = doc(db, 'feeHistory', txId);
      const transaction: FeeTransaction = {
        id: txId,
        studentId: studentId,
        studentName: student.name,
        rollNumber: student.rollNumber,
        className: student.className,
        gender: student.gender,
        feeAmount: student.totalFee || 0,
        amountPaid: additionalAmount,
        remainingFee: Math.max(0, (student.totalFee || 0) - (ledgerMap[studentId]?.paid || 0) - additionalAmount),
        status: 'Paid',
        date: format(now, 'dd/MM/yyyy'),
        time: format(now, 'HH:mm'),
        timestamp: timestamp,
        recordedBy: profile.id,
        recordedByName: profile.name,
        monthId: monthId,
        monthName: monthName,
        createdAt: timestamp,
        monthStartDate: startOfMonth(selectedDate).toISOString(),
        monthEndDate: endOfMonth(selectedDate).toISOString(),
        validFrom: format(startOfMonth(selectedDate), 'dd/MM/yyyy'),
        validTo: format(endOfMonth(selectedDate), 'dd/MM/yyyy')
      };
      batch.set(docRef, transaction);
      batch.update(doc(db, 'students', studentId), { paidFee: (student.paidFee || 0) + additionalAmount });
    });

    try {
      await batch.commit();
      toast({ title: "Audit Synchronized" });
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
               <Button variant={viewMode === 'ledger' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", viewMode === 'ledger' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('ledger')}>
                 <ClipboardList size={16} className="mr-2" /> Active Ledger
               </Button>
             )}
             <Button variant={viewMode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] px-8", viewMode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('history')}>
               <History size={16} className="mr-2" /> Payment History
             </Button>
          </div>
        </div>

        {viewMode === 'ledger' && isStaff ? (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
               <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                  <ClipboardList className="text-primary" size={24} /> {monthName} Settlement Ledger
               </CardTitle>
               {isHeadAdmin && (
                 <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] px-10 text-white shadow-2xl shadow-primary/40">
                   {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                   Synchronize Ledger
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
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students?.map((s) => (
                        <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber}</p>
                          </TableCell>
                          <TableCell><p className="font-black text-white italic text-lg">₹{s.totalFee || 0}</p></TableCell>
                          <TableCell><p className="font-black text-primary italic text-lg">₹{ledgerMap[s.id]?.paid || 0}</p></TableCell>
                          <TableCell className="text-center">
                            <Badge className="bg-primary/10 text-primary font-black uppercase text-[9px] px-3 py-1.5 rounded-xl border-none">Active Cycle</Badge>
                          </TableCell>
                        </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8 animate-in fade-in duration-500">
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
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount (₹)</TableHead>
                          <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.map((tx) => (
                          <TableRow key={tx.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{tx.date}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">{tx.monthName}</p>
                            </TableCell>
                            <TableCell><p className="font-black text-white uppercase italic text-sm">{tx.studentName}</p></TableCell>
                            <TableCell><p className="font-black text-white text-lg">₹{tx.amountPaid}</p></TableCell>
                            <TableCell className="text-center">
                               <Badge className="bg-green-600 text-white font-black uppercase text-[9px] px-3 py-1.5 rounded-xl border-none">Verified</Badge>
                            </TableCell>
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
    </DashboardLayout>
  );
}
