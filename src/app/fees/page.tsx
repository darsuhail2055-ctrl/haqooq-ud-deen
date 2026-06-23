'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  CreditCard, Loader2, Search, 
  CheckCircle2, Wallet, TrendingUp,
  RefreshCw, Save, ShieldAlert,
  Info
} from 'lucide-react';
import { collection, doc, setDoc, query, where } from 'firebase/firestore';
import { FeePayment, User, Student } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localPayments, setLocalPayments] = useState<Record<string, Partial<FeePayment>>>({});
  const [timedOut, setTimedOut] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  const { data: profile, loading: profileLoading } = useDoc<User>(profileRef);

  const isHeadAdmin = profile?.role === 'PRIMARY_ADMIN';
  const isTeacher = profile?.role === 'TEACHER';
  const isStudent = profile?.role === 'STUDENT';
  const isParent = profile?.role === 'PARENT';
  const isStaff = isHeadAdmin || isTeacher;

  // Optimized Identity-Based Queries
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const studentsRef = collection(db, 'students');
    if (isStaff) return studentsRef;
    if (isStudent && user?.uid) return query(studentsRef, where('id', '==', user.uid));
    if (isParent && profile.studentIds?.length) return query(studentsRef, where('id', 'in', profile.studentIds));
    return null;
  }, [db, !!profile, isStaff, isStudent, isParent, user?.uid]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  const paymentsQuery = useMemoFirebase(() => {
    if (!db || !profile || !selectedMonth) return null;
    const paymentsRef = collection(db, 'payments');
    const baseQuery = query(paymentsRef, where('month', '==', selectedMonth));
    
    if (isStaff) return baseQuery;
    if (isStudent && user?.uid) return query(baseQuery, where('studentId', '==', user.uid));
    if (isParent && profile.studentIds?.length) return query(baseQuery, where('studentId', 'in', profile.studentIds));
    return null;
  }, [db, !!profile, isStaff, isStudent, isParent, user?.uid, selectedMonth]);

  const { data: currentPayments, loading: paymentsLoading } = useCollection<FeePayment>(paymentsQuery);

  const BASE_FEE = 100;

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  // Fail-safe watchdog
  useEffect(() => {
    const timer = setTimeout(() => {
      if (profileLoading && !profile) setTimedOut(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, [profileLoading, !!profile]);

  // Sync payments to local state
  useEffect(() => {
    if (currentPayments) {
      const map: Record<string, Partial<FeePayment>> = {};
      currentPayments.forEach(p => { map[p.studentId] = p; });
      setLocalPayments(map);
    }
  }, [currentPayments]);

  const handleUpdateLocalStatus = (studentId: string, status: FeePayment['status']) => {
    let amount = 0;
    if (status === 'Paid') amount = BASE_FEE;
    if (status === 'Unpaid') amount = 0;
    setLocalPayments(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        status,
        amountPaid: status === 'Partial' ? (prev[studentId]?.amountPaid || 0) : amount
      }
    }));
  };

  const handleUpdateLocalAmount = (studentId: string, amountStr: string) => {
    const amount = parseFloat(amountStr) || 0;
    let status: FeePayment['status'] = 'Unpaid';
    if (amount >= BASE_FEE) status = 'Paid';
    else if (amount > 0) status = 'Partial';
    setLocalPayments(prev => ({
      ...prev,
      [studentId]: { ...prev[studentId], amountPaid: amount, status }
    }));
  };

  const handleBulkSync = () => {
    if (!db || !isHeadAdmin || !students) return;
    setBulkSaving(true);
    const timestamp = new Date().toISOString();
    const promises = students.map(s => {
      const payment = localPayments[s.id] || {};
      const paymentId = `p_${s.id}_${selectedMonth}`;
      const docRef = doc(db, 'payments', paymentId);
      const payload: FeePayment = {
        id: paymentId, studentId: s.id, studentName: s.name, className: s.className,
        month: selectedMonth, amountExpected: BASE_FEE, amountPaid: payment.amountPaid || 0,
        status: payment.status || 'Unpaid', datePaid: payment.datePaid || format(new Date(), 'yyyy-MM-dd'),
        updatedAt: timestamp,
      };
      return setDoc(docRef, payload, { merge: true }).catch(() => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: payload
        }));
      });
    });

    Promise.all(promises).then(() => {
      toast({ title: "Financial Registry Synced", description: "All settlements updated successfully." });
    }).finally(() => setBulkSaving(false));
  };

  const feeStats = useMemo(() => {
    if (!students || !isStaff) return null;
    const paymentMap = new Map();
    currentPayments?.forEach(p => paymentMap.set(p.studentId, p));
    let collected = 0; let pending = 0; let paidCount = 0; let partialCount = 0; let unpaidCount = 0;

    students.forEach(s => {
      const payment = paymentMap.get(s.id);
      const paid = payment?.amountPaid || 0;
      const remaining = Math.max(0, BASE_FEE - paid);
      collected += paid; pending += remaining;
      if (remaining === 0) paidCount++; else if (paid === 0) unpaidCount++; else partialCount++;
    });
    return { collected, pending, paid: paidCount, partial: partialCount, unpaid: unpaidCount };
  }, [students, currentPayments, isStaff]);

  const filteredStudents = (students || []).filter(s => 
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.rollNumber.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (userLoading || (profileLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Establishing Financial Handshake...</p>
      </div>
    );
  }

  if (timedOut && !profile) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The financial registry could not be reached. Verify institutional clearance.</p>
          <Button onClick={() => setRetryCount(c => c + 1)} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20">
            <RefreshCw className="mr-2" size={16} /> Re-Sync Registry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-8 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Ledger</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Monthly Fee Registry (Unit: ₹{BASE_FEE})</p>
          </div>
          
          <div className="flex gap-4">
            <Input 
              type="month" 
              value={selectedMonth} 
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-48 bg-white/5 border-white/10 rounded-2xl h-12 font-black uppercase text-[10px] text-white"
            />
            {isHeadAdmin && (
              <Button onClick={handleBulkSync} disabled={bulkSaving} className="bg-primary hover:bg-primary/90 h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8 shadow-xl shadow-primary/20">
                {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                Sync Ledger
              </Button>
            )}
          </div>
        </div>

        {isStaff && feeStats && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            <StatItem title="Collected" value={`₹${feeStats.collected}`} icon={<TrendingUp />} color="text-green-500" />
            <StatItem title="Pending" value={`₹${feeStats.pending}`} icon={<Wallet />} color="text-primary" />
            <StatItem title="Paid Scholars" value={feeStats.paid.toString()} icon={<CheckCircle2 />} color="text-green-500" />
            <StatItem title="Compliance %" value={students?.length ? `${Math.round((feeStats.paid / students.length) * 100)}%` : '0%'} icon={<CreditCard />} color="text-amber-500" />
          </div>
        )}

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
          <div className="p-8 border-b border-white/5 bg-white/2">
            <div className="relative max-w-sm w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Filter Registry..." 
                className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>
          <CardContent className="p-0">
            {studentsLoading || paymentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : filteredStudents.length > 0 ? (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] tracking-widest text-muted-foreground">Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Amount Paid</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Balance</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Status</TableHead>
                      {isHeadAdmin && <TableHead className="px-10 text-right font-black uppercase text-[10px] tracking-widest text-muted-foreground">Registry Control</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredStudents.map((s) => {
                      const payment = localPayments[s.id] || {};
                      const paid = payment.amountPaid || 0;
                      const balance = Math.max(0, BASE_FEE - paid);
                      const status = payment.status || 'Unpaid';
                      return (
                        <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                            <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{s.className} • {s.rollNumber}</p>
                          </TableCell>
                          <TableCell>
                            {isHeadAdmin ? (
                              <div className="relative w-32 group">
                                <Input 
                                  type="number" 
                                  value={paid}
                                  onChange={(e) => handleUpdateLocalAmount(s.id, e.target.value)}
                                  className="h-10 bg-white/5 border-white/10 rounded-xl font-black text-xs text-primary pl-8 group-hover:bg-white/10 transition-all"
                                />
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-white/30 italic">₹</span>
                              </div>
                            ) : <span className="font-black text-primary italic text-sm">₹{paid}</span>}
                          </TableCell>
                          <TableCell className="font-black text-white italic text-sm">₹{balance}</TableCell>
                          <TableCell>
                            <Badge className={cn(
                              "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl shadow-lg",
                              status === 'Paid' ? "bg-green-600 shadow-green-600/20" : status === 'Unpaid' ? "bg-primary shadow-primary/20" : "bg-amber-600 shadow-amber-600/20"
                            )}>{status}</Badge>
                          </TableCell>
                          {isHeadAdmin && (
                            <TableCell className="px-10 text-right">
                              <div className="flex justify-end gap-2">
                                {['Paid', 'Partial', 'Unpaid'].map((st) => (
                                  <Button 
                                    key={st}
                                    size="sm" 
                                    variant={status === st ? 'default' : 'outline'}
                                    className={cn(
                                      "w-10 h-10 p-0 rounded-xl border-white/10 font-black transition-all",
                                      status === st && st === 'Paid' && "bg-green-600 text-white shadow-lg",
                                      status === st && st === 'Unpaid' && "bg-primary text-white shadow-lg",
                                      status === st && st === 'Partial' && "bg-amber-600 text-white shadow-lg"
                                    )}
                                    onClick={() => handleUpdateLocalStatus(s.id, st as any)}
                                  >{st[0]}</Button>
                                ))}
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="py-24 text-center opacity-20 flex flex-col items-center gap-6">
                <Info size={80} />
                <div className="space-y-1">
                  <p className="font-black uppercase tracking-[0.2em]">No Ledger Records Found</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest">Financial synchronization required for this month</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}

function StatItem({ title, value, icon, color }: { title: string, value: string, icon: React.ReactNode, color: string }) {
  return (
    <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 shadow-2xl backdrop-blur-3xl">
      <div className="flex items-center justify-between mb-6">
        <div className={cn("p-4 rounded-2xl bg-white/5", color)}>{icon}</div>
        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground italic">Registry Audit</p>
      </div>
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50 mb-1">{title}</p>
      <p className="text-3xl font-black italic text-white tracking-tighter leading-none">{value}</p>
    </Card>
  );
}
