
'use client';

import { useState, useEffect, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CreditCard, Loader2, Search, CheckCircle2, Wallet, TrendingUp, Save, Info, Clock, ChevronLeft, ChevronRight } from 'lucide-react';
import { collection, doc, setDoc, query, where, limit } from 'firebase/firestore';
import { FeePayment, User, Student, NotificationRecord } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format, addMonths, subMonths, addYears, subYears } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';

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
        amountExpected: BASE_FEE, amountPaid: local.amountPaid || 0, status: local.status || 'Unpaid',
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
      toast({ title: "Ledger Synchronized", description: "Records updated and confirmations logged." });
    }).finally(() => setBulkSaving(false));
  };

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Ledger</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Automated Temporal Recording Active</p>
          </div>
          {isHeadAdmin && (
            <Button onClick={handleBulkSync} disabled={bulkSaving} className="bg-primary h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8 shadow-xl shadow-primary/20">
              {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
              Synchronize Ledger
            </Button>
          )}
        </div>

        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 space-y-8 shadow-2xl">
          <div className="flex flex-wrap items-center gap-6 justify-between">
             <div className="flex items-center gap-2 bg-white/5 p-1.5 rounded-2xl">
                <Button variant={filterType === 'day' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setFilterType('day')}>Day</Button>
                <Button variant={filterType === 'month' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setFilterType('month')}>Month</Button>
                <Button variant={filterType === 'year' ? 'default' : 'ghost'} className="h-10 rounded-xl px-4 font-black uppercase text-[9px]" onClick={() => setFilterType('year')}>Year</Button>
             </div>
             <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" className="text-primary" onClick={() => setFilterPeriod(prev => subMonths(prev, 1))}><ChevronLeft /></Button>
                <span className="text-[11px] font-black uppercase text-white tracking-widest">{format(filterPeriod, filterType === 'month' ? "MMMM yyyy" : "yyyy")}</span>
                <Button variant="ghost" size="icon" className="text-primary" onClick={() => setFilterPeriod(prev => addMonths(prev, 1))}><ChevronRight /></Button>
             </div>
          </div>
        </div>

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
          <CardContent className="p-0">
            {studentsLoading || paymentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <Table>
                <TableHeader className="bg-white/5">
                  <TableRow className="border-white/5">
                    <TableHead className="px-10 font-black uppercase text-[10px]">Identity</TableHead>
                    <TableHead className="font-black uppercase text-[10px]">Amount Paid</TableHead>
                    <TableHead className="font-black uppercase text-[10px]">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students?.map((s) => {
                    const payment = localPayments[s.id] || {};
                    const paid = payment.amountPaid || 0;
                    const status = payment.status || 'Unpaid';
                    return (
                      <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                        <TableCell className="px-10 py-8">
                          <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                          <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{s.rollNumber}</p>
                        </TableCell>
                        <TableCell>
                          <span className="font-black text-primary italic text-sm">₹{paid}</span>
                        </TableCell>
                        <TableCell>
                          <Badge className={cn("font-black uppercase text-[9px]", status === 'Paid' ? "bg-green-600" : "bg-primary")}>{status}</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
