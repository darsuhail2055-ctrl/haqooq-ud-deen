
'use client';

import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CreditCard, Wallet, Plus, Loader2, Search, Filter, CheckCircle2, AlertCircle, FileText } from 'lucide-react';
import { collection, doc, setDoc, query, where, orderBy } from 'firebase/firestore';
import { FeeStructure, FeePayment, User, Student } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

export default function FeesPage() {
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paymentData, setPaymentData] = useState<Partial<FeePayment>>({
    month: format(new Date(), 'yyyy-MM'),
    status: 'Paid',
    amountPaid: 0,
  });

  const profileRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profile } = useDoc<User>(profileRef);

  const isHeadAdmin = profile?.role === 'PRIMARY_ADMIN';
  const isTeacher = profile?.role === 'TEACHER';
  const isParent = profile?.role === 'PARENT';
  const isStudent = profile?.role === 'STUDENT';

  // Fetch Students for Head Admin/Teacher dropdown
  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isHeadAdmin && !isTeacher) return null;
    return collection(db, 'students');
  }, [db, isHeadAdmin, isTeacher]);
  const { data: students } = useCollection<Student>(studentsQuery);

  // Fetch Fee Structures
  const structuresQuery = useMemoFirebase(() => {
    if (!db) return null;
    return collection(db, 'fees');
  }, [db]);
  const { data: structures } = useCollection<FeeStructure>(structuresQuery);

  // Fetch Payments based on role
  const paymentsQuery = useMemoFirebase(() => {
    if (!db || !profile) return null;
    const paymentsRef = collection(db, 'payments');
    if (isHeadAdmin || isTeacher) return query(paymentsRef, orderBy('month', 'desc'));
    if (isParent && profile.studentIds?.length) return query(paymentsRef, where('studentId', 'in', profile.studentIds));
    if (isStudent) return query(paymentsRef, where('studentId', '==', user?.uid));
    return null;
  }, [db, !!profile, isHeadAdmin, isTeacher, isParent, isStudent, user?.uid]);
  const { data: payments, loading: paymentsLoading } = useCollection<FeePayment>(paymentsQuery);

  const handleRecordPayment = async () => {
    if (!db || !isHeadAdmin || !paymentData.studentId) return;
    setSaving(true);
    
    const student = students?.find(s => s.id === paymentData.studentId);
    const structure = structures?.find(s => s.className === student?.className);
    
    const paymentId = `p_${paymentData.studentId}_${paymentData.month}`;
    const docRef = doc(db, 'payments', paymentId);
    
    const payload: FeePayment = {
      id: paymentId,
      studentId: paymentData.studentId,
      studentName: student?.name || 'Unknown',
      className: student?.className || 'Unknown',
      month: paymentData.month || format(new Date(), 'yyyy-MM'),
      amountExpected: structure?.amount || 0,
      amountPaid: Number(paymentData.amountPaid) || 0,
      status: paymentData.status as any,
      datePaid: format(new Date(), 'yyyy-MM-dd'),
      updatedAt: new Date().toISOString(),
    };

    try {
      await setDoc(docRef, payload, { merge: true });
      toast({ title: "Registry Updated", description: "Fee payment has been recorded." });
      setIsDialogOpen(false);
    } catch (error) {
      toast({ variant: "destructive", title: "Sync Failed", description: "Identity registry connection lost." });
    } finally {
      setSaving(false);
    }
  };

  const filteredPayments = (payments || []).filter(p => 
    p.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.month.includes(searchTerm)
  );

  return (
    <DashboardLayout user={profile || { role: 'STUDENT' } as User}>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Financial Registry</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Monthly Institutional Dues</p>
          </div>
          {isHeadAdmin && (
            <Button onClick={() => setIsDialogOpen(true)} className="bg-primary hover:bg-primary/90 h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest px-8 shadow-xl shadow-primary/20">
              <Plus className="mr-2" /> Record Payment
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="bg-zinc-950 border-white/5 rounded-[2rem] p-6">
            <div className="flex items-center gap-4 mb-4">
              <div className="p-3 bg-primary/10 rounded-xl text-primary"><Wallet size={20} /></div>
              <h3 className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Global Revenue</h3>
            </div>
            <p className="text-3xl font-black italic text-white tracking-tighter">
              ₹{payments?.reduce((acc, p) => acc + p.amountPaid, 0) || 0}
            </p>
          </Card>
          <Card className="bg-zinc-950 border-white/5 rounded-[2rem] p-6">
            <div className="flex items-center gap-4 mb-4">
              <div className="p-3 bg-amber-600/10 rounded-xl text-amber-600"><AlertCircle size={20} /></div>
              <h3 className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Pending Collection</h3>
            </div>
            <p className="text-3xl font-black italic text-white tracking-tighter">
              ₹{payments?.reduce((acc, p) => acc + (p.status !== 'Paid' ? (p.amountExpected - p.amountPaid) : 0), 0) || 0}
            </p>
          </Card>
          <Card className="bg-zinc-950 border-white/5 rounded-[2rem] p-6">
            <div className="flex items-center gap-4 mb-4">
              <div className="p-3 bg-green-600/10 rounded-xl text-green-600"><CheckCircle2 size={20} /></div>
              <h3 className="font-black uppercase text-[10px] tracking-widest text-muted-foreground">Compliance Rate</h3>
            </div>
            <p className="text-3xl font-black italic text-white tracking-tighter">
              {payments?.length ? Math.round((payments.filter(p => p.status === 'Paid').length / payments.length) * 100) : 0}%
            </p>
          </Card>
        </div>

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
          <div className="p-8 border-b border-white/5 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="relative max-w-sm w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search payments..." 
                className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-12 border-white/10 rounded-2xl font-black uppercase text-[10px] tracking-widest px-6"><Filter size={16} className="mr-2" /> Filter</Button>
              <Button variant="outline" className="h-12 border-white/10 rounded-2xl font-black uppercase text-[10px] tracking-widest px-6"><FileText size={16} className="mr-2" /> Export</Button>
            </div>
          </div>
          <CardContent className="p-0">
            {paymentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-8 font-black uppercase text-[10px] tracking-widest">Student</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest">Month</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest">Expected</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest">Paid</TableHead>
                      <TableHead className="font-black uppercase text-[10px] tracking-widest">Status</TableHead>
                      <TableHead className="px-8 text-right font-black uppercase text-[10px] tracking-widest">Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPayments.map((p) => (
                      <TableRow key={p.id} className="border-white/5 hover:bg-white/2 transition-colors">
                        <TableCell className="px-8 py-6">
                          <p className="font-black text-white uppercase italic text-sm">{p.studentName}</p>
                          <p className="text-[9px] font-bold text-muted-foreground uppercase opacity-40">{p.className}</p>
                        </TableCell>
                        <TableCell className="font-black text-white italic text-xs uppercase">{p.month}</TableCell>
                        <TableCell className="font-black text-white italic text-xs">₹{p.amountExpected}</TableCell>
                        <TableCell className="font-black text-primary italic text-xs">₹{p.amountPaid}</TableCell>
                        <TableCell>
                          <Badge className={cn(
                            "font-black uppercase text-[8px] tracking-widest px-3 py-1 rounded-lg",
                            p.status === 'Paid' ? "bg-green-600/20 text-green-600 border-green-600/20" : p.status === 'Unpaid' ? "bg-primary/20 text-primary border-primary/20" : "bg-amber-600/20 text-amber-600 border-amber-600/20"
                          )} variant="outline">{p.status}</Badge>
                        </TableCell>
                        <TableCell className="px-8 text-right text-[10px] font-black uppercase text-muted-foreground opacity-40">{p.datePaid || 'Pending'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Record Fee Payment</DialogTitle>
          </DialogHeader>
          <div className="grid gap-6 py-6">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Select Student</Label>
              <select 
                className="bg-white/5 border border-white/10 rounded-xl h-12 px-4 text-xs font-bold text-white outline-none"
                value={paymentData.studentId}
                onChange={(e) => setPaymentData({...paymentData, studentId: e.target.value})}
              >
                <option value="" className="bg-black">Choose Student Identity...</option>
                {students?.map(s => <option key={s.id} value={s.id} className="bg-black">{s.name} ({s.className})</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Month (YYYY-MM)</Label>
                <Input 
                  type="month" 
                  value={paymentData.month} 
                  onChange={(e) => setPaymentData({...paymentData, month: e.target.value})}
                  className="bg-white/5 border-white/10 rounded-xl h-12 font-bold"
                />
              </div>
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Amount Paid</Label>
                <Input 
                  type="number" 
                  value={paymentData.amountPaid} 
                  onChange={(e) => setPaymentData({...paymentData, amountPaid: Number(e.target.value)})}
                  className="bg-white/5 border-white/10 rounded-xl h-12 font-bold"
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Payment Status</Label>
              <select 
                className="bg-white/5 border border-white/10 rounded-xl h-12 px-4 text-xs font-bold text-white outline-none"
                value={paymentData.status}
                onChange={(e) => setPaymentData({...paymentData, status: e.target.value as any})}
              >
                <option value="Paid" className="bg-black">Paid</option>
                <option value="Unpaid" className="bg-black">Unpaid</option>
                <option value="Partial" className="bg-black">Partial</option>
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} className="font-black uppercase text-[10px] tracking-widest">Abort</Button>
            <Button onClick={handleRecordPayment} disabled={saving} className="bg-primary hover:bg-primary/90 font-black uppercase text-[10px] tracking-widest h-12 px-8 rounded-xl">
              {saving ? <Loader2 className="animate-spin mr-2" /> : <CheckCircle2 className="mr-2" />}
              Synchronize Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
