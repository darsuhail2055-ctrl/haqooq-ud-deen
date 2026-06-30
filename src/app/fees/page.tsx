
'use client';

import { useState, useMemo, useEffect } from 'react';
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
  ArrowUpRight, Trash2, Calendar, Clock
} from 'lucide-react';
import { collection, doc, writeBatch, query, where, orderBy, limit, deleteDoc } from 'firebase/firestore';
import { User, Student, NotificationRecord, FeeTransaction } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
  const [viewMode, setViewMode] = useState<'ledger' | 'history'>('ledger');
  const [searchTerm, setSearchTerm] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localChanges, setLocalChanges] = useState<Record<string, number>>({});
  const [genderFilter, setGenderFilter] = useState<'all' | 'Male' | 'Female'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Settled' | 'Unpaid' | 'Partial'>('all');

  // Monthly Validity State
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const monthId = format(selectedDate, 'yyyy-MM');
  const monthName = format(selectedDate, 'MMMM yyyy');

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

  // Registry Query
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    if (isParent && profile.studentIds?.length) return query(studentsRef, where('id', 'in', profile.studentIds));
    return null;
  }, [db, !!profile, isStaff, isStudent, isParent, user?.uid]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  // Monthly Records Query
  const monthlyHistoryQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const histRef = collection(db, 'feeHistory');
    if (viewMode === 'ledger') {
      return query(histRef, where('monthId', '==', monthId));
    } else {
      let q = query(histRef, orderBy('timestamp', 'desc'));
      if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
      if (isStudent && user?.uid) q = query(q, where('studentId', '==', user.uid));
      return query(q, limit(1000));
    }
  }, [db, !!profile, viewMode, monthId, isStaff, isParent, isStudent, user?.uid]);

  const { data: historyRecords, loading: historyLoading } = useCollection<FeeTransaction>(monthlyHistoryQuery);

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
      const student = students.find(s => s.id === studentId);
      if (!student) return;

      const monthlyRecord = historyRecords?.find(r => r.studentId === studentId && r.monthId === monthId);
      const currentMonthPaid = (monthlyRecord?.amountPaid || 0) + additionalAmount;
      const totalAssigned = student.totalFee || 0;
      
      const status = currentMonthPaid >= totalAssigned && totalAssigned > 0 ? 'Settled' : (currentMonthPaid > 0 ? 'Partial' : 'Unpaid');
      const docId = `${monthId}_${studentId}`;
      const docRef = doc(db, 'feeHistory', docId);

      const transaction: FeeTransaction = {
        id: docId,
        studentId: studentId,
        studentName: student.name,
        rollNumber: student.rollNumber,
        className: student.className,
        gender: student.gender,
        amountPaid: currentMonthPaid,
        remainingFee: Math.max(0, totalAssigned - currentMonthPaid),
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
        validTo: format(endOfMonth(selectedDate), 'dd/MM/yyyy')
      };

      batch.set(docRef, transaction, { merge: true });

      // Update global totals on student doc for historical context if needed
      if (additionalAmount > 0) {
        const studentRef = doc(db, 'students', studentId);
        const userRef = doc(db, 'users', studentId);
        const newGlobalPaid = (student.paidFee || 0) + additionalAmount;
        batch.update(studentRef, { paidFee: newGlobalPaid });
        batch.update(userRef, { paidFee: newGlobalPaid });

        if (student.parentId) {
          const notifId = `notif_fee_${Date.now()}_${studentId}`;
          batch.set(doc(db, 'notifications', notifId), {
            id: notifId, recipientId: student.parentId, title: `Monthly Fee: ${monthName}`,
            body: `Payment of ₹${additionalAmount} received for ${student.name}. Status: ${status}.`,
            type: 'FEE', studentId: studentId, timestamp: timestamp, isRead: false
          });
        }
      }
    });

    try {
      await batch.commit();
      toast({ title: "Monthly Registry Synchronized", description: "Ledger status updated for " + monthName });
      setLocalChanges({});
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setBulkSaving(false);
    }
  };

  const monthlyStats = useMemo(() => {
    const s = { 
      totalAssigned: 0, 
      collected: 0, 
      pending: 0, 
      settledCount: 0,
      boysPaid: 0, 
      girlsPaid: 0, 
      boysPending: 0, 
      girlsPending: 0,
      boysSettled: 0,
      girlsSettled: 0
    };
    
    if (!students) return s;

    students.forEach(st => {
      const record = historyRecords?.find(r => r.studentId === st.id && r.monthId === monthId);
      const assigned = st.totalFee || 0;
      const paid = record?.amountPaid || 0;
      const pending = Math.max(0, assigned - paid);
      const isSettled = record?.status === 'Settled';

      s.totalAssigned += assigned;
      s.collected += paid;
      s.pending += pending;
      if (isSettled) s.settledCount++;

      if (st.gender === 'Male') {
        s.boysPaid += paid;
        s.boysPending += pending;
        if (isSettled) s.boysSettled++;
      } else {
        s.girlsPaid += paid;
        s.girlsPending += pending;
        if (isSettled) s.girlsSettled++;
      }
    });
    return s;
  }, [students, historyRecords, monthId]);

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesGender = genderFilter === 'all' || s.gender === genderFilter;
      return matchesSearch && matchesGender;
    });
  }, [students, searchTerm, genderFilter]);

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Syncing Monthly Registry...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12 pb-32">
        <div className="flex flex-col md:flex-row sm:items-center justify-between gap-8">
          <div className="space-y-1">
            <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter leading-none">Monthly Finance</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">TEMPORAL VALIDITY & SETTLEMENT LEDGER</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
             <Button variant={viewMode === 'ledger' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'ledger' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('ledger')}>
               <ClipboardList size={16} className="mr-2" /> Settlement Ledger
             </Button>
             <Button variant={viewMode === 'history' ? 'default' : 'outline'} className={cn("h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8", viewMode === 'history' ? "bg-primary text-white" : "border-white/10 text-white")} onClick={() => setViewMode('history')}>
               <History size={16} className="mr-2" /> Full History
             </Button>
          </div>
        </div>

        {/* --- MONTH PICKER --- */}
        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 shadow-2xl backdrop-blur-3xl flex flex-col md:flex-row items-center justify-between gap-8">
           <div className="flex items-center gap-6">
              <div className="p-4 bg-primary/10 rounded-2xl text-primary">
                 <Calendar size={24} />
              </div>
              <div>
                 <p className="text-[9px] font-black uppercase text-muted-foreground tracking-widest">Active Billing Cycle</p>
                 <h2 className="text-2xl font-black text-white uppercase italic">{monthName}</h2>
              </div>
           </div>
           <div className="flex items-center gap-4">
              <Select value={monthId} onValueChange={(v) => setSelectedDate(new Date(v + '-01'))}>
                <SelectTrigger className="w-48 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[10px] tracking-widest">
                  <SelectValue placeholder="Select Month" />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-white/10 text-white max-h-[300px]">
                   {Array.from({length: 12}).map((_, i) => {
                      const d = new Date(new Date().getFullYear(), i, 1);
                      const mId = format(d, 'yyyy-MM');
                      return <SelectItem key={mId} value={mId}>{format(d, 'MMMM yyyy')}</SelectItem>
                   })}
                </SelectContent>
              </Select>
           </div>
        </div>

        {/* --- MONTHLY ANALYTICS --- */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 animate-in fade-in duration-700">
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-4 tracking-widest italic flex items-center gap-2"><Wallet size={12} className="text-primary" /> Monthly Collection</p>
              <p className="text-4xl font-black text-white italic tracking-tighter">₹{monthlyStats.collected}</p>
              <p className="text-[8px] font-bold text-muted-foreground uppercase mt-2">Target: ₹{monthlyStats.totalAssigned}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-primary mb-4 tracking-widest italic flex items-center gap-2"><TrendingUp size={12} /> Pending Revenue</p>
              <p className="text-4xl font-black text-primary italic tracking-tighter">₹{monthlyStats.pending}</p>
              <p className="text-[8px] font-bold text-muted-foreground uppercase mt-2">{monthlyStats.settledCount} Scholars Settled</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-blue-500 mb-4 tracking-widest italic flex items-center gap-2"><IndianRupee size={12} /> Boys Monthly</p>
              <p className="text-3xl font-black text-blue-500 italic tracking-tighter">₹{monthlyStats.boysPaid}</p>
              <p className="text-[8px] font-bold text-muted-foreground uppercase mt-2">{monthlyStats.boysSettled} Boys Settled</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-2xl">
              <p className="text-[9px] font-black uppercase text-pink-500 mb-4 tracking-widest italic flex items-center gap-2"><IndianRupee size={12} /> Girls Monthly</p>
              <p className="text-3xl font-black text-pink-500 italic tracking-tighter">₹{monthlyStats.girlsPaid}</p>
              <p className="text-[8px] font-bold text-muted-foreground uppercase mt-2">{monthlyStats.girlsSettled} Girls Settled</p>
           </Card>
        </div>

        {viewMode === 'ledger' ? (
          <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
            <CardHeader className="p-10 border-b border-white/5 bg-white/2 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
               <div>
                  <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter flex items-center gap-4">
                     <ClipboardList className="text-primary" size={24} /> {monthName} Settlement Registry
                  </CardTitle>
                  <CardDescription className="text-[10px] font-bold uppercase tracking-widest opacity-40 mt-2">Adjust monthly payments. Records are valid for {monthName}.</CardDescription>
               </div>
               {isHeadAdmin && (
                 <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] tracking-widest px-10 shadow-2xl shadow-primary/40 text-white hover:bg-primary/90 transition-all">
                   {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                   Synchronize Monthly Ledger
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
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Monthly Cap (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Paid this Month (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Record Payment (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredStudents.map((s) => {
                        const record = historyRecords?.find(r => r.studentId === s.id && r.monthId === monthId);
                        const assigned = s.totalFee || 0;
                        const paidThisMonth = record?.amountPaid || 0;
                        const status = record?.status || 'Unpaid';

                        return (
                          <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                            <TableCell className="px-10 py-8">
                              <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className}</p>
                            </TableCell>
                            <TableCell>
                               <p className="font-black text-white italic text-lg">₹{assigned}</p>
                            </TableCell>
                            <TableCell>
                               <p className={cn("font-black italic text-lg", paidThisMonth >= assigned ? "text-green-500" : "text-primary")}>₹{paidThisMonth}</p>
                            </TableCell>
                            <TableCell>
                               {isHeadAdmin ? (
                                 <div className="flex items-center gap-3">
                                    <Input 
                                      type="number" 
                                      placeholder="Amount..."
                                      value={localChanges[s.id] || ''} 
                                      onChange={(e) => handleUpdateLocal(s.id, Number(e.target.value))} 
                                      className="h-10 bg-white/5 border-white/10 rounded-xl font-black text-white text-xs w-24" 
                                    />
                                    <span className="text-[8px] font-black uppercase text-muted-foreground">ADD</span>
                                 </div>
                               ) : <span className="text-muted-foreground/30 text-[9px] uppercase font-black">Restricted</span>}
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge className={cn(
                                "font-black uppercase text-[9px] px-4 py-2 rounded-xl text-white border-none",
                                status === 'Settled' ? "bg-green-600 shadow-green-600/10" : status === 'Unpaid' ? "bg-primary shadow-primary/10" : "bg-amber-600 shadow-amber-600/10"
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
                <History className="text-primary" size={24} /> Global Payment History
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
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Validity Period</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount (₹)</TableHead>
                        <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {historyRecords?.map((tx) => (
                        <TableRow key={tx.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{tx.date}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">{tx.time}</p>
                          </TableCell>
                          <TableCell>
                            <p className="font-black text-primary uppercase text-[10px] mb-1">{tx.monthName}</p>
                            <p className="text-[8px] font-bold text-muted-foreground uppercase opacity-40">{tx.validFrom} - {tx.validTo}</p>
                          </TableCell>
                          <TableCell>
                            <p className="font-black text-white uppercase italic text-sm">{tx.studentName}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {tx.rollNumber}</p>
                          </TableCell>
                          <TableCell>
                             <div className="flex items-center gap-3">
                                <ArrowUpRight className="text-green-500" size={16} />
                                <p className="font-black text-white text-lg">₹{tx.amountPaid}</p>
                             </div>
                          </TableCell>
                          <TableCell className="text-center">
                             <Badge className={cn(
                                "font-black uppercase text-[9px] px-3 py-1.5 rounded-xl border-none",
                                tx.status === 'Settled' ? "bg-green-600" : "bg-primary"
                             )}>{tx.status}</Badge>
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
