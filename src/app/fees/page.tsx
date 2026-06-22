'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  CreditCard, Loader2, Search, 
  CheckCircle2, AlertCircle, IndianRupee, 
  Save, History, Wallet, TrendingUp,
  RefreshCw, LogOut, ShieldAlert
} from 'lucide-react';
import { collection, doc, setDoc, query, where, orderBy } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { FeePayment, User, Student } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localPayments, setLocalPayments] = useState<Record<string, Partial<FeePayment>>>({});
  
  const [timedOut, setTimedOut] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const BASE_FEE = 100;

  // 1. Authentication & Timeout Watchdog
  useEffect(() => {
    if (!userLoading && !user) {
      router.push('/');
    }
  }, [user, userLoading, router]);

  useEffect(() => {
    timeoutRef.current = setTimeout(() => {
      setTimedOut(true);
    }, 10000); // 10 second fail-safe

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [retryCount]);

  // 2. Profile Handshake
  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, retryCount]);
  
  const { data: profile, loading: profileLoading, error: profileError } = useDoc<User>(profileRef);

  useEffect(() => {
    if (profile) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setTimedOut(false);
    }
    if (profileError) {
      console.error("[Fees Registry] Profile handshake error:", profileError);
    }
  }, [profile, profileError]);

  const role = profile?.role;
  const isHeadAdmin = role === 'PRIMARY_ADMIN';
  const isTeacher = role === 'TEACHER';
  const isParent = role === 'PARENT';
  const isStudent = role === 'STUDENT';
  const isStaff = isHeadAdmin || isTeacher;

  // 3. Institutional Queries
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);
  
  const { data: students, loading: studentsLoading, error: studentsError } = useCollection<Student>(studentsQuery);

  const paymentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return query(collection(db, 'payments'), where('month', '==', selectedMonth));
  }, [db, isStaff, selectedMonth]);
  
  const { data: currentPayments, loading: paymentsLoading, error: paymentsError } = useCollection<FeePayment>(paymentsQuery);

  // Log failures for diagnostics
  useEffect(() => {
    if (studentsError) console.error("[Fees Registry] Student collection query failed:", studentsError);
    if (paymentsError) console.error("[Fees Registry] Payment collection query failed:", paymentsError);
  }, [studentsError, paymentsError]);

  // Sync local state when DB payments change
  useEffect(() => {
    if (currentPayments) {
      const map: Record<string, Partial<FeePayment>> = {};
      currentPayments.forEach(p => {
        map[p.studentId] = p;
      });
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
    else status = 'Unpaid';

    setLocalPayments(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        amountPaid: amount,
        status: status
      }
    }));
  };

  const handleBulkSync = async () => {
    if (!db || !isHeadAdmin || !students) return;
    setBulkSaving(true);
    
    const timestamp = new Date().toISOString();
    const promises = students.map(s => {
      const payment = localPayments[s.id] || {};
      const paymentId = `p_${s.id}_${selectedMonth}`;
      const docRef = doc(db, 'payments', paymentId);
      
      const payload: FeePayment = {
        id: paymentId,
        studentId: s.id,
        studentName: s.name,
        className: s.className,
        month: selectedMonth,
        amountExpected: BASE_FEE,
        amountPaid: payment.amountPaid || 0,
        status: payment.status || 'Unpaid',
        datePaid: payment.datePaid || format(new Date(), 'yyyy-MM-dd'),
        updatedAt: timestamp,
      };

      return setDoc(docRef, payload, { merge: true }).catch(err => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: payload
        }));
      });
    });

    try {
      await Promise.all(promises);
      toast({ title: "Registry Synchronized", description: "Per-student calculations updated." });
    } finally {
      setBulkSaving(false);
    }
  };

  const feeStats = useMemo(() => {
    if (!students) return { collected: 0, pending: 0, paid: 0, partial: 0, unpaid: 0 };
    
    const paymentMap = new Map();
    currentPayments?.forEach(p => paymentMap.set(p.studentId, p));

    let collected = 0;
    let pending = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;

    students.forEach(s => {
      const payment = paymentMap.get(s.id);
      const paid = payment?.amountPaid || 0;
      const remaining = Math.max(0, BASE_FEE - paid);
      
      collected += paid;
      pending += remaining;

      if (remaining === 0) paidCount++;
      else if (paid === 0) unpaidCount++;
      else partialCount++;
    });

    return { collected, pending, paid: paidCount, partial: partialCount, unpaid: unpaidCount };
  }, [students, currentPayments]);

  const filteredStudents = (students || []).filter(s => 
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.rollNumber.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const familyPaymentsQuery = useMemoFirebase(() => {
    if (!db || (!isParent && !isStudent)) return null;
    const q = collection(db, 'payments');
    if (isStudent) return query(q, where('studentId', '==', user?.uid), orderBy('month', 'desc'));
    if (isParent && profile?.studentIds?.length) return query(q, where('studentId', 'in', profile.studentIds), orderBy('month', 'desc'));
    return null;
  }, [db, isParent, isStudent, !!profile, user?.uid]);
  
  const { data: familyPayments } = useCollection<FeePayment>(familyPaymentsQuery);

  // Recovery UI for Infinite Spinners
  if (userLoading || (profileLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black text-white space-y-8 p-6 text-center">
        <Loader2 className="animate-spin text-primary" size={64} />
        <div className="space-y-4">
          <p className="text-[10px] font-black uppercase tracking-[0.5em] animate-pulse">Synchronizing Financial Registry...</p>
        </div>
      </div>
    );
  }

  if (timedOut || profileError || (!profile && !profileLoading)) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">
            The institutional financial registry could not be reached. Check your network or authorized clearance.
          </p>
          <div className="flex flex-col gap-3 pt-4">
            <Button onClick={() => setRetryCount(c => c + 1)} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
              <RefreshCw className="mr-2" size={16} /> Re-Sync Session
            </Button>
            <Button variant="ghost" className="text-muted-foreground font-black uppercase tracking-widest text-[10px]" onClick={() => signOut(auth!)}>
              <LogOut className="mr-2" size={14} /> Return to Portal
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
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Monthly Fee Registry (Unit: {BASE_FEE})</p>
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
                Sync Registry
              </Button>
            )}
          </div>
        </div>

        {isStaff ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatItem title="Collected" value={`₹${feeStats.collected}`} icon={<TrendingUp />} color="text-green-500" />
              <StatItem title="Pending" value={`₹${feeStats.pending}`} icon={<Wallet />} color="text-primary" />
              <StatItem title="Paid Students" value={feeStats.paid.toString()} icon={<CheckCircle2 />} color="text-green-500" />
              <StatItem title="Compliance Rate" value={students?.length ? `${Math.round((feeStats.paid / students.length) * 100)}%` : '0%'} icon={<CreditCard />} color="text-amber-500" />
            </div>

            <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
              <div className="p-8 border-b border-white/5">
                <div className="relative max-w-sm w-full">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                  <Input 
                    placeholder="Filter registry..." 
                    className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
              </div>
              <CardContent className="p-0">
                {studentsLoading || paymentsLoading ? (
                  <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white/5">
                        <TableRow className="border-white/5">
                          <TableHead className="px-8 font-black uppercase text-[10px] tracking-widest text-muted-foreground">Identity</TableHead>
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Amount Paid</TableHead>
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Remaining</TableHead>
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Status</TableHead>
                          {isHeadAdmin && <TableHead className="px-8 text-right font-black uppercase text-[10px] tracking-widest text-muted-foreground">Dispatch Status</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredStudents.length > 0 ? filteredStudents.map((s) => {
                          const payment = localPayments[s.id] || {};
                          const paid = payment.amountPaid || 0;
                          const balance = Math.max(0, BASE_FEE - paid);
                          const status = payment.status || 'Unpaid';

                          return (
                            <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors group">
                              <TableCell className="px-8 py-6">
                                <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                                <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{s.className} • {s.rollNumber}</p>
                              </TableCell>
                              <TableCell>
                                {isHeadAdmin ? (
                                  <div className="relative w-32">
                                    <Input 
                                      type="number" 
                                      value={paid}
                                      onChange={(e) => handleUpdateLocalAmount(s.id, e.target.value)}
                                      className="h-9 bg-white/5 border-white/10 rounded-xl font-black text-xs text-primary pl-6"
                                    />
                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-white/30">₹</span>
                                  </div>
                                ) : (
                                  <span className="font-black text-primary italic text-xs">₹{paid}</span>
                                )}
                              </TableCell>
                              <TableCell className="font-black text-white italic text-xs">₹{balance}</TableCell>
                              <TableCell>
                                <Badge className={cn(
                                  "font-black uppercase text-[8px] tracking-widest px-3 py-1 rounded-lg shadow-lg",
                                  status === 'Paid' ? "bg-green-600 shadow-green-600/20" : status === 'Unpaid' ? "bg-primary shadow-primary/20" : "bg-amber-600 shadow-amber-600/20"
                                )}>{status}</Badge>
                              </TableCell>
                              {isHeadAdmin && (
                                <TableCell className="px-8 text-right">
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
                        }) : (
                          <TableRow>
                            <TableCell colSpan={isHeadAdmin ? 5 : 4} className="h-48 text-center">
                              <AlertCircle size={48} className="mx-auto text-white/5 mb-4" />
                              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20">No matching registry entries found</p>
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <h2 className="text-xl font-black text-white uppercase italic tracking-tighter mb-4 flex items-center gap-3">
                <History className="text-primary" /> Individual Registry
              </h2>
              {familyPayments?.map((p, i) => (
                <Card key={i} className="bg-white/5 border-white/5 rounded-3xl p-8 hover:bg-white/10 transition-all">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
                    <div className="space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-widest text-primary">{p.month}</p>
                      <h3 className="text-lg font-black text-white uppercase italic">{p.studentName}</h3>
                      <p className="text-[9px] font-bold text-muted-foreground uppercase">Registry Handshake: {p.datePaid}</p>
                    </div>
                    <div className="text-right space-y-2 w-full sm:w-auto">
                      <div className="flex items-center justify-between sm:justify-end gap-4">
                        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Paid:</span>
                        <span className="text-2xl font-black italic text-white tracking-tighter">₹{p.amountPaid}</span>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-4">
                        <span className="text-[9px] font-bold uppercase text-muted-foreground">Remaining:</span>
                        <span className="text-sm font-black text-primary">₹{Math.max(0, BASE_FEE - p.amountPaid)}</span>
                      </div>
                      <Badge className={cn(
                        "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl shadow-lg",
                        p.status === 'Paid' ? "bg-green-600" : p.status === 'Partial' ? "bg-amber-600" : "bg-primary"
                      )}>{p.status}</Badge>
                    </div>
                  </div>
                </Card>
              ))}
              {!familyPayments?.length && !paymentsLoading && (
                <div className="py-24 text-center opacity-20">
                  <CreditCard size={80} className="mx-auto mb-6" />
                  <p className="font-black uppercase tracking-[0.2em]">No Individual Records Found</p>
                </div>
              )}
            </div>
            
            <div className="space-y-8">
              <Card className="bg-primary p-8 rounded-[2.5rem] text-white shadow-2xl relative overflow-hidden group">
                <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform" />
                <IndianRupee size={48} className="mb-6 opacity-40" />
                <h3 className="text-2xl font-black uppercase italic tracking-tighter mb-2">Registry Dues</h3>
                <p className="text-4xl font-black italic tracking-tighter mb-4">
                  ₹{familyPayments?.reduce((acc, p) => acc + Math.max(0, BASE_FEE - p.amountPaid), 0) || 0}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 leading-relaxed">
                  Individual balance across all institutional months.
                </p>
              </Card>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

function StatItem({ title, value, icon, color }: { title: string, value: string, icon: React.ReactNode, color: string }) {
  return (
    <Card className="bg-zinc-950 border-white/5 rounded-[2rem] p-8 shadow-2xl">
      <div className="flex items-center justify-between mb-4">
        <div className={cn("p-3 rounded-2xl bg-white/5", color)}>{icon}</div>
        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground italic">Registry Intelligence</p>
      </div>
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-60 mb-1">{title}</p>
      <p className="text-3xl font-black italic text-white tracking-tighter">{value}</p>
    </Card>
  );
}
