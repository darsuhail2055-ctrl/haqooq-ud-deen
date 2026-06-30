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
import { 
  CreditCard, Loader2, Search, 
  CheckCircle2, Wallet, TrendingUp,
  Save, Info, Clock, ChevronLeft, ChevronRight, Filter
} from 'lucide-react';
import { collection, doc, setDoc, query, where, limit, orderBy } from 'firebase/firestore';
import { FeePayment, User, Student } from '@/lib/types';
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
    
    if (filterType === 'day') {
      q = query(q, where('datePaid', '==', format(filterPeriod, 'yyyy-MM-dd')));
    } else if (filterType === 'month') {
      q = query(q, where('month', '==', format(filterPeriod, 'yyyy-MM')));
    } else {
      q = query(q, where('year', '==', format(filterPeriod, 'yyyy')));
    }
    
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
    if (!isHeadAdmin) return;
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
    if (!db || !isHeadAdmin || !students || !profile) return;
    setBulkSaving(true);
    
    const now = new Date();
    const isoString = now.toISOString();
    const timePaid = format(now, "HH:mm");
    const datePaidStr = format(now, "yyyy-MM-dd"); // Actual current date for new payments
    const monthPaidStr = format(filterPeriod, "yyyy-MM"); // Month being paid for
    const yearPaidStr = format(filterPeriod, "yyyy");

    const promises = students.map(s => {
      const existing = currentPayments?.find(p => p.studentId === s.id);
      const local = localPayments[s.id] || {};
      
      // Skip if no local changes and record already exists
      if (existing && existing.amountPaid === local.amountPaid && existing.status === local.status) {
        return Promise.resolve();
      }

      // Skip if nothing marked and no existing record
      if (!existing && !local.amountPaid && !local.status) {
        return Promise.resolve();
      }

      const paymentId = existing?.id || `p_${s.id}_${monthPaidStr}`;
      const docRef = doc(db, 'payments', paymentId);
      
      const payload: FeePayment = {
        id: paymentId, 
        studentId: s.id, 
        studentName: s.name, 
        rollNumber: s.rollNumber,
        className: s.className,
        month: monthPaidStr, 
        year: yearPaidStr,
        amountExpected: BASE_FEE, 
        amountPaid: local.amountPaid || 0,
        status: local.status || 'Unpaid', 
        datePaid: existing?.datePaid || datePaidStr,
        timePaid: existing?.timePaid || timePaid,
        recordedBy: profile.id,
        recordedByName: profile.name,
        createdAt: existing?.createdAt || isoString,
        updatedAt: isoString,
      };
      
      return setDoc(docRef, payload, { merge: true }).catch(async () => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: payload
        }));
      });
    });

    Promise.all(promises).then(() => {
      toast({ title: "Financial Ledger Synchronized", description: "Permanent records updated with actual temporal data." });
    }).finally(() => setBulkSaving(false));
  };

  const adjustPeriod = (direction: 'prev' | 'next') => {
    if (filterType === 'day') {
      setFilterPeriod(prev => direction === 'prev' ? subMonths(prev, 1) : addMonths(prev, 1));
    } else if (filterType === 'month') {
      setFilterPeriod(prev => direction === 'prev' ? subMonths(prev, 1) : addMonths(prev, 1));
    } else {
      setFilterPeriod(prev => direction === 'prev' ? subYears(prev, 1) : addYears(prev, 1));
    }
  };

  const detailedStats = useMemo(() => {
    if (!students) return null;
    const paymentMap = new Map();
    currentPayments?.forEach(p => paymentMap.set(p.studentId, p));

    const stats = {
      global: { collected: 0, pending: 0, paid: 0, partial: 0, unpaid: 0 },
    };

    students.forEach(s => {
      const payment = paymentMap.get(s.id);
      const paid = payment?.amountPaid || 0;
      const remaining = Math.max(0, BASE_FEE - paid);
      const isPaid = remaining === 0;
      const isUnpaid = paid === 0;
      const isPartial = paid > 0 && remaining > 0;

      stats.global.collected += paid;
      stats.global.pending += remaining;
      if (isPaid) stats.global.paid++;
      else if (isUnpaid) stats.global.unpaid++;
      else if (isPartial) stats.global.partial++;
    });

    return stats;
  }, [students, currentPayments]);

  const filteredStudents = (students || []).filter(s => {
    const matchesSearch = (s.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (s.rollNumber || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesGender = genderFilter === 'all' || s.gender === genderFilter;
    
    const payment = localPayments[s.id] || {};
    const status = payment.status || 'Unpaid';
    const matchesStatus = statusFilter === 'all' || status === statusFilter;

    return matchesSearch && matchesGender && matchesStatus;
  });

  if (userLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Establishing Financial Handshake...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Ledger</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Automated Temporal Recording Active</p>
          </div>
          
          <div className="flex flex-wrap gap-4">
            {isHeadAdmin && (
              <Button onClick={handleBulkSync} disabled={bulkSaving} className="bg-primary hover:bg-primary/90 h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8 shadow-xl shadow-primary/20">
                {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
                Synchronize Ledger
              </Button>
            )}
          </div>
        </div>

        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 space-y-8 shadow-2xl">
          <div className="flex flex-wrap items-center gap-6 justify-between">
             <div className="flex items-center gap-2 bg-white/5 p-1.5 rounded-2xl">
                <Button 
                  variant={filterType === 'day' ? 'default' : 'ghost'} 
                  className="h-10 rounded-xl px-4 font-black uppercase text-[9px] tracking-widest"
                  onClick={() => setFilterType('day')}
                >Day</Button>
                <Button 
                  variant={filterType === 'month' ? 'default' : 'ghost'} 
                  className="h-10 rounded-xl px-4 font-black uppercase text-[9px] tracking-widest"
                  onClick={() => setFilterType('month')}
                >Month</Button>
                <Button 
                  variant={filterType === 'year' ? 'default' : 'ghost'} 
                  className="h-10 rounded-xl px-4 font-black uppercase text-[9px] tracking-widest"
                  onClick={() => setFilterType('year')}
                >Year</Button>
             </div>

             <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" className="text-primary h-12 w-12 rounded-2xl" onClick={() => adjustPeriod('prev')}>
                  <ChevronLeft size={24} />
                </Button>
                
                {filterType === 'day' ? (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-12 px-6 bg-white/5 border-white/10 rounded-xl text-white font-black uppercase text-[10px]">
                        {format(filterPeriod, "MMMM d, yyyy")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0 bg-black border-white/10">
                      <Calendar mode="single" selected={filterPeriod} onSelect={(d) => d && setFilterPeriod(d)} />
                    </PopoverContent>
                  </Popover>
                ) : (
                  <span className="text-[11px] font-black uppercase text-white tracking-widest">
                    {filterType === 'month' ? format(filterPeriod, "MMMM yyyy") : format(filterPeriod, "yyyy")}
                  </span>
                )}

                <Button variant="ghost" size="icon" className="text-primary h-12 w-12 rounded-2xl" onClick={() => adjustPeriod('next')}>
                  <ChevronRight size={24} />
                </Button>
             </div>
          </div>
        </div>

        {detailedStats && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <StatCard title="Collected" value={`₹${detailedStats.global.collected}`} label="Filtered Audit" icon={<TrendingUp />} color="bg-zinc-950/40 border-white/5" iconColor="text-green-500" />
            <StatCard title="Outstanding" value={`₹${detailedStats.global.pending}`} label="Filtered Audit" icon={<Wallet />} color="bg-zinc-950/40 border-white/5" iconColor="text-primary" />
            <StatCard title="Settled Units" value={detailedStats.global.paid.toString()} label="Filtered Audit" icon={<CheckCircle2 />} color="bg-zinc-950/40 border-white/5" iconColor="text-green-500" />
            <StatCard title="Compliance" value={`${Math.round((detailedStats.global.paid / (students?.length || 1)) * 100)}%`} label="Filtered Audit" icon={<CreditCard />} color="bg-primary text-white" />
          </div>
        )}

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
          <div className="p-8 border-b border-white/5 bg-white/2 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="relative max-w-sm w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search Identity..." 
                className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            
            {isStaff && (
              <div className="flex flex-wrap items-center gap-4">
                <Select value={genderFilter} onValueChange={(v: any) => setGenderFilter(v)}>
                  <SelectTrigger className="w-32 h-10 bg-white/5 border-white/10 rounded-xl text-[10px] font-black uppercase text-white">
                    <SelectValue placeholder="Demographic" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All</SelectItem>
                    <SelectItem value="Male">Boys</SelectItem>
                    <SelectItem value="Female">Girls</SelectItem>
                  </SelectContent>
                </Select>
                
                <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                  <SelectTrigger className="w-36 h-10 bg-white/5 border-white/10 rounded-xl text-[10px] font-black uppercase text-white">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Paid">Paid</SelectItem>
                    <SelectItem value="Unpaid">Unpaid</SelectItem>
                    <SelectItem value="Partial">Partial</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          
          <CardContent className="p-0">
            {studentsLoading || paymentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : filteredStudents.length > 0 ? (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount Paid</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Balance</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Status</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Registry History</TableHead>
                      {isHeadAdmin && <TableHead className="px-10 text-right font-black uppercase text-[10px] text-muted-foreground">Action</TableHead>}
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
                              <div className="relative w-32">
                                <Input 
                                  type="number" 
                                  value={paid}
                                  onChange={(e) => handleUpdateLocalAmount(s.id, e.target.value)}
                                  className="h-10 bg-white/5 border-white/10 rounded-xl font-black text-xs text-primary pl-8"
                                />
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-white/30 italic">₹</span>
                              </div>
                            ) : <span className="font-black text-primary italic text-sm">₹{paid}</span>}
                          </TableCell>
                          <TableCell className="font-black text-white italic text-sm">₹{balance}</TableCell>
                          <TableCell>
                            <Badge className={cn(
                              "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl shadow-lg",
                              status === 'Paid' ? "bg-green-600" : status === 'Unpaid' ? "bg-primary" : "bg-amber-600"
                            )}>{status}</Badge>
                          </TableCell>
                          <TableCell className="text-[9px] font-black uppercase text-muted-foreground opacity-40">
                            <div className="flex flex-col gap-1">
                               <span className="flex items-center gap-1">
                                 <Clock size={10} /> 
                                 {payment.createdAt ? format(new Date(payment.createdAt), 'MMM d, HH:mm') : 'No Sync'}
                               </span>
                               {payment.updatedAt && payment.updatedAt !== payment.createdAt && (
                                 <span className="text-[8px] italic text-amber-500">Updated: {format(new Date(payment.updatedAt), 'MMM d, HH:mm')}</span>
                               )}
                               <span>By: {payment.recordedByName || 'System'}</span>
                            </div>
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
                                      "w-10 h-10 p-0 rounded-xl border-white/10 font-black",
                                      status === st && st === 'Paid' && "bg-green-600 text-white shadow-lg shadow-green-600/20",
                                      status === st && st === 'Unpaid' && "bg-primary text-white shadow-lg shadow-primary/20",
                                      status === st && st === 'Partial' && "bg-amber-600 text-white shadow-lg shadow-amber-600/20"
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
              <div className="py-32 text-center opacity-20 flex flex-col items-center gap-6">
                <Info size={80} />
                <p className="font-black uppercase tracking-[0.2em]">No financial matches found</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, label, color, iconColor }: { title: string, value: string, icon: React.ReactNode, label: string, color: string, iconColor?: string }) {
  return (
    <Card className={cn("rounded-[2rem] overflow-hidden border-none shadow-2xl transition-all hover:scale-[1.02] backdrop-blur-3xl", color)}>
      <div className="p-8">
        <div className="flex justify-between items-start mb-6">
          <div className={cn("p-4 rounded-xl bg-white/5", iconColor || "text-white")}>
            {icon}
          </div>
          <p className="text-[8px] font-black uppercase tracking-widest opacity-50 italic">{label}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[9px] font-black uppercase tracking-widest opacity-70">{title}</p>
          <p className="text-3xl font-black italic tracking-tighter leading-none">{value}</p>
        </div>
      </div>
    </Card>
  );
}
