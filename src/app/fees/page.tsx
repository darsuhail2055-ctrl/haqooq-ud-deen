
'use client';

import { useState, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Search, Wallet, Save, TrendingUp, CheckCircle2, IndianRupee } from 'lucide-react';
import { collection, doc, writeBatch, query, where } from 'firebase/firestore';
import { User, Student, NotificationRecord } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';

export default function FeesPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [localChanges, setLocalChanges] = useState<Record<string, { totalFee: number, paidFee: number }>>({});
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

  const handleUpdateLocal = (studentId: string, field: 'totalFee' | 'paidFee', value: number) => {
    if (!isHeadAdmin) return;
    setLocalChanges(prev => {
      const student = students?.find(s => s.id === studentId);
      const current = prev[studentId] || { 
        totalFee: student?.totalFee || 0, 
        paidFee: student?.paidFee || 0 
      };
      return {
        ...prev,
        [studentId]: { ...current, [field]: value }
      };
    });
  };

  const handleBulkSync = async () => {
    if (!db || !isHeadAdmin || !students) return;
    setBulkSaving(true);
    const batch = writeBatch(db);
    const now = new Date().toISOString();

    Object.entries(localChanges).forEach(([studentId, changes]) => {
      const studentRef = doc(db, 'students', studentId);
      const userRef = doc(db, 'users', studentId);
      
      batch.update(studentRef, { 
        totalFee: changes.totalFee, 
        paidFee: changes.paidFee 
      });
      batch.update(userRef, { 
        totalFee: changes.totalFee, 
        paidFee: changes.paidFee 
      });

      // Notify parent if payment increased
      const original = students.find(s => s.id === studentId);
      if (original && original.parentId && changes.paidFee > (original.paidFee || 0)) {
        const notifId = `notif_fee_${Date.now()}_${studentId}`;
        const notifData: NotificationRecord = {
          id: notifId, recipientId: original.parentId, title: 'Fee Payment Received',
          body: `Confirming total collected payment of ₹${changes.paidFee} for ${original.name}.`,
          type: 'FEE', studentId: studentId, timestamp: now, isRead: false
        };
        batch.set(doc(db, 'notifications', notifId), notifData);
      }
    });

    try {
      await batch.commit();
      toast({ title: "Ledger Synchronized", description: "All scholar financial records updated." });
      setLocalChanges({});
    } catch (e) {
      toast({ variant: "destructive", title: "Sync Failure" });
    } finally {
      setBulkSaving(false);
    }
  };

  const filteredStudents = useMemo(() => {
    if (!students) return [];
    return students.filter(s => {
      const changes = localChanges[s.id] || {};
      const total = changes.totalFee !== undefined ? changes.totalFee : (s.totalFee || 0);
      const paid = changes.paidFee !== undefined ? changes.paidFee : (s.paidFee || 0);
      const status = paid >= total && total > 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');

      const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesGender = genderFilter === 'all' || s.gender === genderFilter;
      const matchesStatus = statusFilter === 'all' || status === statusFilter;
      
      return matchesSearch && matchesGender && matchesStatus;
    });
  }, [students, localChanges, searchTerm, genderFilter, statusFilter]);

  const stats = useMemo(() => {
    const s = { total: 0, collected: 0, pending: 0, boysPaid: 0, girlsPaid: 0 };
    if (!students) return s;
    students.forEach(student => {
      const changes = localChanges[student.id] || {};
      const total = changes.totalFee !== undefined ? changes.totalFee : (student.totalFee || 0);
      const paid = changes.paidFee !== undefined ? changes.paidFee : (student.paidFee || 0);
      
      s.total += total;
      s.collected += paid;
      s.pending += Math.max(0, total - paid);
      if (student.gender === 'Male') s.boysPaid += paid;
      else if (student.gender === 'Female') s.girlsPaid += paid;
    });
    return s;
  }, [students, localChanges]);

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
            <Button onClick={handleBulkSync} disabled={bulkSaving || Object.keys(localChanges).length === 0} className="bg-primary h-14 rounded-2xl font-black uppercase text-[10px] tracking-widest px-10 shadow-2xl shadow-primary/40 text-white hover:bg-primary/90 transition-all">
              {bulkSaving ? <Loader2 className="animate-spin mr-2" /> : <Save className="mr-2" size={16} />}
              Synchronize Ledger
            </Button>
          )}
        </div>

        {/* Real-Time Financial Analytics */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><Wallet size={12} className="text-primary" /> Total Collected</p>
              <p className="text-3xl font-black text-white italic tracking-tighter leading-none">₹{stats.collected}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2"><TrendingUp size={12} className="text-primary" /> Total Pending</p>
              <p className="text-3xl font-black text-primary italic tracking-tighter leading-none">₹{stats.pending}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2 text-blue-500"><IndianRupee size={12} /> Boys Collected</p>
              <p className="text-3xl font-black text-blue-500 italic tracking-tighter leading-none">₹{stats.boysPaid}</p>
           </Card>
           <Card className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 border shadow-xl">
              <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest italic flex items-center gap-2 text-pink-500"><IndianRupee size={12} /> Girls Collected</p>
              <p className="text-3xl font-black text-pink-500 italic tracking-tighter leading-none">₹{stats.girlsPaid}</p>
           </Card>
        </div>

        {/* Command Filtering */}
        <div className="bg-zinc-950/60 p-8 rounded-[2.5rem] border border-white/5 shadow-2xl backdrop-blur-3xl">
          <div className="flex flex-wrap items-center gap-8 justify-between">
             <div className="relative w-full sm:w-80">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                <Input placeholder="Filter registry by identity..." className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl text-sm font-bold" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
             </div>
             <div className="flex flex-wrap items-center gap-4">
                <Select value={genderFilter} onValueChange={(v: any) => setGenderFilter(v)}>
                  <SelectTrigger className="w-40 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[9px] tracking-widest">
                    <SelectValue placeholder="Gender" />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-900 border-white/10 text-white">
                    <SelectItem value="all">All Genders</SelectItem>
                    <SelectItem value="Male">Boys</SelectItem>
                    <SelectItem value="Female">Girls</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                  <SelectTrigger className="w-40 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-black uppercase text-[9px] tracking-widest">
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

        {/* Financial Registry Ledger */}
        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
          <CardContent className="p-0">
            {studentsLoading ? (
              <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-white/5">
                    <TableRow className="border-white/5">
                      <TableHead className="px-10 font-black uppercase text-[10px] text-muted-foreground">Scholar Identity</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Total Assigned (₹)</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground">Amount Paid (₹)</TableHead>
                      <TableHead className="font-black uppercase text-[10px] text-muted-foreground text-center">Settlement</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredStudents.map((s) => {
                      const changes = localChanges[s.id] || {};
                      const total = changes.totalFee !== undefined ? changes.totalFee : (s.totalFee || 0);
                      const paid = changes.paidFee !== undefined ? changes.paidFee : (s.paidFee || 0);
                      const status = paid >= total && total > 0 ? 'Paid' : (paid > 0 ? 'Partial' : 'Unpaid');

                      return (
                        <TableRow key={s.id} className="border-white/5 hover:bg-white/2 transition-colors">
                          <TableCell className="px-10 py-8">
                            <p className="font-black text-white uppercase italic text-sm">{s.name}</p>
                            <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-40">Roll: {s.rollNumber} • {s.className} ({s.gender})</p>
                          </TableCell>
                          <TableCell>
                            {isHeadAdmin ? (
                              <Input 
                                type="number" 
                                value={total} 
                                onChange={(e) => handleUpdateLocal(s.id, 'totalFee', Number(e.target.value))}
                                className="h-12 bg-white/5 border-white/10 rounded-xl font-black text-white text-sm w-32"
                              />
                            ) : (
                              <p className="font-black text-white italic text-lg">₹{total}</p>
                            )}
                          </TableCell>
                          <TableCell>
                            {isHeadAdmin ? (
                              <Input 
                                type="number" 
                                value={paid} 
                                onChange={(e) => handleUpdateLocal(s.id, 'paidFee', Number(e.target.value))}
                                className="h-12 bg-white/5 border-white/10 rounded-xl font-black text-primary text-sm w-32"
                              />
                            ) : (
                              <p className="font-black text-primary italic text-lg">₹{paid}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge className={cn(
                              "font-black uppercase text-[9px] tracking-widest px-4 py-2 rounded-xl text-white border-none shadow-lg",
                              status === 'Paid' ? "bg-green-600 shadow-green-600/10" : status === 'Unpaid' ? "bg-primary shadow-primary/10" : "bg-amber-600 shadow-amber-600/10"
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
      </div>
    </DashboardLayout>
  );
}
