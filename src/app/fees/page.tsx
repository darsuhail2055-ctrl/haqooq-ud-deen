'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CreditCard, Loader2, Search, Wallet, Save, ChevronLeft, ChevronRight, Trash2, TrendingUp, CheckCircle2 } from 'lucide-react';
import { collection, doc, setDoc, query, where, limit, deleteDoc } from 'firebase/firestore';
import { FeePayment, User, Student, NotificationRecord } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format, addMonths, subMonths } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPeriod, setFilterPeriod] = useState<Date>(new Date());
  const [filterType, setFilterType] = useState<'day' | 'month' | 'year'>('month');
  
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localPayments, setLocalPayments] = useState<Record<string, Partial<FeePayment>>>({});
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
    if (!db || !profile) return null;
    const paymentsRef = collection(db, 'payments');
    let q = query(paymentsRef);
    if (filterType === 'day') q = query(q, where('datePaid', '==', format(filterPeriod, 'yyyy-MM-dd')));
    else if (filterType === 'month') q = query(q, where('month', '==', format(filterPeriod, 'yyyy-MM')));
    else q = query(q, where('year', '==', format(filterPeriod, 'yyyy')));
    if (isStudent && user?.uid) q = query(q, where('studentId', '==', user.uid));
    if (isParent && profile.studentIds?.length) q = query(q, where('studentId', 'in', profile.studentIds));
    return query(q, limit(1000));
  }, [db, !!profile, isStudent, isParent, user?.uid, filterPeriod, filterType]);

  const { data: currentPayments, loading: paymentsLoading } = useCollection<FeePayment>(paymentsQuery);

  const BASE_FEE = 100;

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  useEffect(() => {
    if (currentPayments) {
      const map: Record<string, Partial<FeePayment>> = {};
      currentPayments.forEach(p => { map[p.studentId] = p; });
      setLocalPayments(map);
    }
  }, [currentPayments]);

  const handleUpdateLocalStatus = (studentId: string, status: FeePayment['status']) => {
    if (!isHeadAdmin) return;
    setLocalPayments(prev => ({
      ...prev,
      [studentId]: { ...prev[studentId], status, amountPaid: status === 'Paid' ? BASE_FEE : status === 'Unpaid' ? 0 : (prev[studentId]?.amountPaid || 0) }
    }));
  };

  const handleBulkSync = () => {
    if (!db || !isHeadAdmin || !students || !profile) return;
    setBulkSaving(true);
    const now = new Date();
    const isoString = now.toISOString();
    const monthPaidStr = format(filterPeriod, "yyyy-MM");

    const promises = students.map(s => {
      const existing = currentPayments?.find(p => p.studentId === s.id);
      const local = localPayments[s.id] || {};
      if (existing && existing.amountPaid === local.amountPaid && existing.status === local.status) return Promise.resolve();
      if (!existing && !local.amountPaid && !local.status) return Promise.resolve();

      const paymentId = existing?.id || `p_${s.id}_${monthPaidStr}`;
      const payload: FeePayment = {
        id: paymentId, studentId: s.id, studentName: s.name, rollNumber: s.rollNumber,
        className: s.className, month: monthPaidStr, year: format(filterPeriod, "yyyy"),
        amountExpected: BASE_FEE, amountPaid: local.amountPaid || 0, status: (local.status || 'Unpaid') as any,
        datePaid: existing?.datePaid || format(now, "yyyy-MM-dd"),
        timePaid: existing?.timePaid || format(now, "HH:mm"),
        recordedBy: profile.id, recordedByName: profile.name,
        createdAt: existing?.createdAt || isoString, updatedAt: isoString,
      };
      
      return setDoc(doc(db, 'payments', paymentId), payload, { merge: true }).then(() => {
        if (s.parentId && (local.status === 'Paid' || local.status === 'Partial')) {
          const notifId = `notif_fee_${Date.now()}_${s.id}`;
          const notifData: NotificationRecord = {
            id: notifId, recipientId: s.parentId, title: 'Fee Payment Received',
            body: `Confirming payment of ₹${payload.amountPaid} for ${s.name} (${monthPaidStr}).`,
            type: 'FEE', studentId: s.id, timestamp: isoString, isRead: false
          };
          setDoc(doc(db, 'notifications', notifId), notifData);
        }
      });
    });

    Promise.all(promises).then(() => {
      toast({ title: "Ledger Synchronized", description: "All financial records updated authoritatively." });
    }).finally(() => setBulkSaving(false));
  };

  const handleDeleteRecord = async (id: string) => {
    if (!db || !isHeadAdmin) return;
    try {
      await deleteDoc(doc(db, 'payments', id));
      toast({ title: "Record Purged" });
    } catch (e) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({ path: `/payments/${id}`, operation: 'delete' }));
    }
  };

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const payment = localPayments[s.id] || {};
      const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) || s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesGender = genderFilter === 'all' || s.gender === genderFilter;
      const matchesStatus = statusFilter === 'all' || (payment.status || 'Unpaid') === statusFilter;
      return matchesSearch && matchesGender && matchesStatus;
    });
  }, [students, localPayments, searchTerm, genderFilter, statusFilter]);

  const stats = useMemo(() => {
    const s = { total: 0, paid: 0, partial: 0, unpaid: 0, collected: 0, pending: 0 };
    if (!students) return s;
    s.total = students.length;
    students.forEach(student => {
      const p = localPayments[student.id] || {};
      s.collected += p.amountPaid || 0;
      s.pending += Math.max(0, BASE_FEE - (p.amountPaid || 0));
      if (p.status === 'Paid') s.paid++;
      else if (p.status === 'Partial') s.partial++;
      else s.unpaid++;
    });
    return s;
  }, [students, localPayments]);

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
      <div className="space-y-12 pb-24">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter leading-none">Financial Ledger</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">INSTITUTIONAL SETTLEMENT TRACKING</p>
          </div>
          {isHeadAdmin && (
            <Button onClick={handleBulkSync} disabled={bulkSaving} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] tracking-widest px-10 shadow-2xl shadow-primary/40 text-white hover:bg-primary/90 transition-all">
              {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
              Synchronize Ledger
            </Button>
          )}
        </div>

        {/* Dynamic Analytics Header */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 animate-in slide-in-from-bottom-4 duration-500">
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl backdrop-blur-3xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><Wallet size={12} className="text-primary" /> Total Collection</p>
              <p className="text-3xl font-black text-white italic tracking-tighter leading-none">₹{stats.collected}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl backdrop-blur-3xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><TrendingUp size={12} className="text-primary" /> Pending Amount</p>
              <p className="text-3xl font-black text-primary italic tracking-tighter leading-none">₹{stats.pending}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl backdrop-blur-3xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><CheckCircle2 size={12} className="text-green-500" /> Settlement Ratio</p>
              <p className="text-3xl font-black text-green-500 italic tracking-tighter leading-none">{Math.round((stats.paid / stats.total) * 100 || 0)}%</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl backdrop-blur-3xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><CreditCard size={12} className="text-amber-500" /> Active Debtors</p>
              <p className="text-3xl font-black text-amber-500 italic tracking-tighter leading-none">{stats.unpaid + stats.partial}</p>
           </Card>
        </div>

        {/* Advanced Filter Command Bar */}
        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 space-y-8 shadow-2xl backdrop-blur-3xl">
          <div className="flex flex-wrap items-center gap-8 justify-between">
             <div className="flex items-center gap-2 bg-white/5 p-1 rounded-2xl border border-white/10">
                <Button variant={filterType === 'day' ? 'default' : 'ghost'} className="h-10 rounded-xl px-6 font-black uppercase text-[9px]" onClick={() => setFilterType('day')}>Day</Button>
                <Button variant={filterType === 'month' ? 'default' : 'ghost'} className="h-10 rounded-xl px-6 font-black uppercase text-[9px]" onClick={() => setFilterType('month')}>Month</Button>
                <Button variant={filterType === 'year' ? 'default' : 'ghost'} className="h-10 rounded-xl px-6 font-black uppercase text-[9px]" onClick={() => setFilterType('year')}>Year</Button>
             </div>
             
             <div className="flex items-center gap-6">
                <Button variant="ghost" size="icon" className="text-primary hover:bg-primary/10 rounded-xl" onClick={() => setFilterPeriod(prev => subMonths(prev, 1))}><ChevronLeft /></Button>
                <span className="text-[12px] font-black uppercase text-white tracking-[0.2em] italic leading-none">{format(filterPeriod, filterType === 'month' ? "MMMM yyyy" : "yyyy")}</span>
                <Button variant="ghost" size="icon" className="text-primary hover:bg-primary/10 rounded-xl" onClick={() => setFilterPeriod(prev => addMonths(prev, 1))}><ChevronRight /></Button>
             </div>

             <div className="flex flex-wrap items-center gap-4">
                <div className="relative w-full sm:w-64">
                   <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
                   <Input placeholder="Filter registry..." className="pl-10 h-11 bg-white/5 border-white/10 rounded-xl text-xs font-bold" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                </div>
                <Select value={genderFilter} onValueChange={(v: any) => setGenderFilter(v)}>
                  <SelectTrigger className="w-36 h-11 bg-white/5 border-white/10 rounded-xl text-white font-black uppercase text-[9px] tracking-widest">
                    <SelectValue placeholder="Gender" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="Male">Boys</SelectItem>
                    <SelectItem value="Female">Girls</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                  <SelectTrigger className="w-36 h-11 bg-white/5 border-white/10 rounded-xl text-white font-black uppercase text-[9px] tracking-widest">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Paid">Settled</SelectItem>
                    <SelectItem value="Unpaid">Unpaid</SelectItem>
                    <SelectItem value="Partial">Partial</SelectItem>
                  </SelectContent>
                </Select>
             </div>
          </div>
        </div>

        {/* Financial Registry Table */}
        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl border">
          <CardContent className="p-0">
            {studentsLoading || paymentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Financial Data</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Registry Status</TableHead>
                      {isHeadAdmin && <TableHead className="text-right px-10 font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredStudents.map((s) => {
                      const payment = localPayments[s.id] || {};
                      const status = payment.status || 'Unpaid';
                      const paid = payment.amountPaid || 0;
                      return (
                        <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className} ({s.gender || 'M'})</p>
                          </TableCell>
                          <TableCell>
                            {isHeadAdmin ? (
                              <div className="space-y-2">
                                <Label className="text-[9px] font-black uppercase opacity-40 tracking-widest">Amount Received (₹)</Label>
                                <Input 
                                  type="number" 
                                  value={paid} 
                                  onChange={(e) => setLocalPayments(prev => ({ ...prev, [s.id]: { ...prev[s.id], amountPaid: Number(e.target.value) } }))}
                                  className="h-12 bg-white/5 border-white/10 rounded-xl font-black text-primary text-sm w-32 focus:border-primary"
                                />
                              </div>
                            ) : (
                              <div className="flex items-center gap-3">
                                 <div className="p-2 rounded-lg bg-primary/5 text-primary"><Wallet size={16} /></div>
                                 <p className="font-black text-primary italic text-lg leading-none">₹{paid}</p>
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            {isHeadAdmin ? (
                              <div className="flex gap-2">
                                {['Paid', 'Partial', 'Unpaid'].map(st => (
                                  <Button key={st} size="sm" variant={status === st ? 'default' : 'outline'} className={cn("h-10 rounded-xl font-black uppercase text-[9px] px-4 border-white/10", status === st && (st === 'Paid' ? "bg-green-600 text-white" : st === 'Unpaid' ? "bg-primary text-white" : "bg-amber-600 text-white"))} onClick={() => handleUpdateLocalStatus(s.id, st as any)}>
                                    {st}
                                  </Button>
                                ))}
                              </div>
                            ) : (
                              <Badge className={cn("font-black uppercase text-[9px] tracking-widest px-4 py-2 rounded-xl text-white border-none shadow-lg", status === 'Paid' ? "bg-green-600 shadow-green-600/10" : status === 'Unpaid' ? "bg-primary shadow-primary/10" : "bg-amber-600 shadow-amber-600/10")}>{status}</Badge>
                            )}
                          </TableCell>
                          {isHeadAdmin && (
                            <TableCell className="px-10 text-right">
                              {payment.id && (
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl hover:bg-primary/5"><Trash2 size={16} /></Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-xl font-black uppercase italic tracking-tighter">Purge Record?</AlertDialogTitle>
                                      <AlertDialogDescription className="text-[11px] font-bold uppercase text-muted-foreground leading-relaxed mt-4">Erase this financial settlement from the permanent institutional historical ledger? Irreversible.</AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter className="mt-8 gap-4">
                                      <AlertDialogCancel className="bg-white/5 border-none rounded-xl font-black uppercase text-[10px] h-12">Cancel</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleDeleteRecord(payment.id!)} className="bg-primary rounded-xl font-black uppercase text-[10px] h-12 px-8 shadow-xl shadow-primary/20">Confirm Purge</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
