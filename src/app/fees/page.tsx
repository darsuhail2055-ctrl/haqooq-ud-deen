
'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  CreditCard, Wallet, Plus, Loader2, Search, Filter, 
  CheckCircle2, AlertCircle, FileText, IndianRupee, 
  Calendar as CalendarIcon, Save
} from 'lucide-react';
import { collection, doc, setDoc, query, where, orderBy, getDocs } from 'firebase/firestore';
import { FeeStructure, FeePayment, User, Student } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';

export default function FeesPage() {
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Fee state for bulk sync
  const [localPayments, setLocalPayments] = useState<Record<string, Partial<FeePayment>>>({});

  const profileRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profile } = useDoc<User>(profileRef);

  const isHeadAdmin = profile?.role === 'PRIMARY_ADMIN';
  const isTeacher = profile?.role === 'TEACHER';
  const isParent = profile?.role === 'PARENT';
  const isStudent = profile?.role === 'STUDENT';
  const isStaff = isHeadAdmin || isTeacher;

  // Fetch all students for the registry
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);
  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  // Fetch current month payments
  const paymentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return query(collection(db, 'payments'), where('month', '==', selectedMonth));
  }, [db, isStaff, selectedMonth]);
  const { data: currentPayments, loading: paymentsLoading } = useCollection<FeePayment>(paymentsQuery);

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
    setLocalPayments(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        status
      }
    }));
  };

  const handleUpdateLocalAmount = (studentId: string, amount: string) => {
    const num = parseFloat(amount) || 0;
    setLocalPayments(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        amountPaid: num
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
        amountExpected: payment.amountExpected || 1000, // Default if not found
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
      toast({ title: "Registry Synchronized", description: "Monthly financial records updated." });
    } finally {
      setBulkSaving(false);
    }
  };

  const filteredStudents = (students || []).filter(s => 
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.rollNumber.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Family View logic
  const familyPaymentsQuery = useMemoFirebase(() => {
    if (!db || (!isParent && !isStudent)) return null;
    const q = collection(db, 'payments');
    if (isStudent) return query(q, where('studentId', '==', user?.uid), orderBy('month', 'desc'));
    if (isParent && profile?.studentIds?.length) return query(q, where('studentId', 'in', profile.studentIds), orderBy('month', 'desc'));
    return null;
  }, [db, isParent, isStudent, !!profile, user?.uid]);
  const { data: familyPayments } = useCollection<FeePayment>(familyPaymentsQuery);

  if (!profile) return (
    <div className="flex items-center justify-center h-screen bg-black">
      <Loader2 className="animate-spin text-primary" size={48} />
    </div>
  );

  return (
    <DashboardLayout user={profile}>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Monthly Institutional Dues & Revenue</p>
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
                Sync Month
              </Button>
            )}
          </div>
        </div>

        {isStaff ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <StatItem title="Expected Collection" value={`₹${students?.length ? students.length * 1000 : 0}`} icon={<Wallet />} color="text-primary" />
              <StatItem title="Actual Collection" value={`₹${currentPayments?.reduce((acc, p) => acc + p.amountPaid, 0) || 0}`} icon={<CheckCircle2 />} color="text-green-500" />
              <StatItem title="Outstanding Balance" value={`₹${(students?.length ? students.length * 1000 : 0) - (currentPayments?.reduce((acc, p) => acc + p.amountPaid, 0) || 0)}`} icon={<AlertCircle />} color="text-amber-500" />
            </div>

            <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
              <div className="p-8 border-b border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="relative max-w-sm w-full">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                  <Input 
                    placeholder="Search student identity..." 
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
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Expected</TableHead>
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Amount Paid</TableHead>
                          <TableHead className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Status</TableHead>
                          {isHeadAdmin && <TableHead className="px-8 text-right font-black uppercase text-[10px] tracking-widest text-muted-foreground">Actions</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredStudents.map((s) => {
                          const payment = localPayments[s.id] || {};
                          const status = payment.status || 'Unpaid';
                          const paid = payment.amountPaid || 0;
                          const expected = payment.amountExpected || 1000;

                          return (
                            <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors group">
                              <TableCell className="px-8 py-6">
                                <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                                <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{s.className} • {s.rollNumber}</p>
                              </TableCell>
                              <TableCell className="font-black text-white italic text-xs">₹{expected}</TableCell>
                              <TableCell>
                                {isHeadAdmin ? (
                                  <Input 
                                    type="number" 
                                    value={paid}
                                    onChange={(e) => handleUpdateLocalAmount(s.id, e.target.value)}
                                    className="w-24 h-9 bg-white/5 border-white/10 rounded-xl font-black text-xs text-primary"
                                  />
                                ) : (
                                  <span className="font-black text-primary italic text-xs">₹{paid}</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge className={cn(
                                  "font-black uppercase text-[8px] tracking-widest px-3 py-1 rounded-lg shadow-lg transition-all",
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
                        })}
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
                <CreditCard className="text-primary" /> Personal Payment Ledger
              </h2>
              {familyPayments?.map((p, i) => (
                <Card key={i} className="bg-white/5 border-white/5 rounded-3xl p-8 hover:bg-white/10 transition-all">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
                    <div className="space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-widest text-primary">{p.month}</p>
                      <h3 className="text-lg font-black text-white uppercase italic">{p.studentName}</h3>
                      <p className="text-[9px] font-bold text-muted-foreground uppercase">Compliance Date: {p.datePaid}</p>
                    </div>
                    <div className="text-right space-y-2 w-full sm:w-auto">
                      <div className="flex items-center justify-between sm:justify-end gap-4">
                        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Settled:</span>
                        <span className="text-2xl font-black italic text-white tracking-tighter">₹{p.amountPaid}</span>
                      </div>
                      <Badge className={cn(
                        "font-black uppercase text-[9px] tracking-widest px-4 py-1.5 rounded-xl shadow-lg",
                        p.status === 'Paid' ? "bg-green-600" : "bg-primary"
                      )}>{p.status}</Badge>
                    </div>
                  </div>
                </Card>
              ))}
              {!familyPayments?.length && (
                <div className="py-24 text-center opacity-20">
                  <CreditCard size={80} className="mx-auto mb-6" />
                  <p className="font-black uppercase tracking-[0.2em]">No Records Found</p>
                </div>
              )}
            </div>
            
            <div className="space-y-8">
              <Card className="bg-primary p-8 rounded-[2.5rem] text-white shadow-2xl relative overflow-hidden group">
                <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform" />
                <IndianRupee size={48} className="mb-6 opacity-40" />
                <h3 className="text-2xl font-black uppercase italic tracking-tighter mb-2">Pending Balance</h3>
                <p className="text-4xl font-black italic tracking-tighter mb-4">
                  ₹{familyPayments?.filter(p => p.status !== 'Paid').reduce((acc, p) => acc + (p.amountExpected - p.amountPaid), 0) || 0}
                </p>
                <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 leading-relaxed">
                  Outstanding dues from previous months. Please synchronize with the Head Admin.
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
        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground italic">Institutional Intel</p>
      </div>
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-60 mb-1">{title}</p>
      <p className="text-3xl font-black italic text-white tracking-tighter">{value}</p>
    </Card>
  );
}
