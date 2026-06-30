
'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Loader2, BookOpen, Link as LinkIcon, AlertCircle, RefreshCw, ShieldAlert, KeyRound, Mail, User as UserIcon } from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { collection, doc, setDoc, writeBatch, query, where, deleteDoc } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword } from 'firebase/auth';
import { firebaseConfig } from '@/firebase/config';
import { Student, User, AuditLog, Gender } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useRouter } from 'next/navigation';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';

export default function StudentsPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    rollNumber: '',
    className: '',
    section: 'A',
    gender: 'Male' as Gender,
    avatar: '',
    initialFee: 100 // Default assigned fee
  });

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isTeacher = profileData?.role === 'TEACHER';
  const isStaff = isAdmin || isTeacher;

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const createAuditLog = (action: string, targetId: string, targetEmail: string) => {
    if (!db || !profileData) return;
    const logId = `log_${Date.now()}`;
    const logData: AuditLog = {
      id: logId,
      actorId: profileData.id,
      actorName: profileData.name,
      targetId: targetId,
      targetEmail: targetEmail,
      action,
      timestamp: new Date().toISOString()
    };
    setDoc(doc(db, 'logs', logId), logData);
  };

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !isAdmin) return;

    if (!formData.name || !formData.email || !formData.password || !formData.rollNumber || !formData.className) {
      toast({ variant: "destructive", title: "Incomplete Payload", description: "All registry fields are mandatory." });
      return;
    }

    setSaving(true);
    let secondaryApp;

    try {
      secondaryApp = initializeApp(firebaseConfig, `secondary-${Date.now()}`);
      const secondaryAuth = getAuth(secondaryApp);
      const userCredential = await createUserWithEmailAndPassword(secondaryAuth, formData.email, formData.password);
      const studentUid = userCredential.user.uid;

      const batch = writeBatch(db);
      
      const studentProfile: User = {
        id: studentUid,
        name: formData.name,
        email: formData.email.toLowerCase(),
        role: 'STUDENT',
        status: 'Active',
        gender: formData.gender,
        className: formData.className,
        rollNumber: formData.rollNumber,
        studentIds: [],
        totalFee: formData.initialFee,
        paidFee: 0
      };

      const studentRecord: Student = {
        id: studentUid,
        name: formData.name,
        email: formData.email.toLowerCase(),
        className: formData.className,
        rollNumber: formData.rollNumber,
        gender: formData.gender,
        section: formData.section || 'A',
        avatar: formData.avatar || '',
        totalFee: formData.initialFee,
        paidFee: 0
      };

      batch.set(doc(db, 'users', studentUid), studentProfile);
      batch.set(doc(db, 'students', studentUid), studentRecord);

      await batch.commit();
      
      createAuditLog("Institutional Enrollment Created", studentUid, formData.email);
      toast({ title: "Enrollment Synchronized" });
      
      setIsDialogOpen(false);
      setFormData({ name: '', email: '', password: '', rollNumber: '', className: '', section: 'A', gender: 'Male', avatar: '', initialFee: 100 });

    } catch (err: any) {
      toast({ variant: "destructive", title: "Registry Collision", description: err.message });
    } finally {
      if (secondaryApp) await deleteApp(secondaryApp);
      setSaving(false);
    }
  };

  const filteredStudents = (students || []).filter(s => {
    const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
    if (activeTab === 'boys') return matchesSearch && s.gender === 'Male';
    if (activeTab === 'girls') return matchesSearch && s.gender === 'Female';
    return matchesSearch;
  });

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
          <div>
            <h1 className="text-3xl md:text-4xl font-black text-white italic uppercase tracking-tighter">Student Registry</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Institutional Enrollment Monitoring</p>
          </div>
          {isAdmin && (
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <Button onClick={() => setIsDialogOpen(true)} className="bg-primary text-white h-14 px-10 rounded-2xl uppercase font-black text-[10px] tracking-widest shadow-xl shadow-primary/40">
                <Plus size={20} className="mr-2" /> Register Student
              </Button>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white max-w-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
                <DialogHeader className="pb-6 border-b border-white/5">
                  <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">New Institutional Enrollment</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleRegisterStudent} className="space-y-8 pt-8">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Full Legal Name</Label>
                      <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold uppercase" required />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Institutional Email</Label>
                      <Input type="email" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold" required />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Initial Fee Amount (₹)</Label>
                      <Input type="number" value={formData.initialFee} onChange={(e) => setFormData({...formData, initialFee: Number(e.target.value)})} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold" required />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Roll ID</Label>
                      <Input value={formData.rollNumber} onChange={(e) => setFormData({...formData, rollNumber: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-xl font-black font-mono text-primary uppercase" required />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Gender Identity</Label>
                    <RadioGroup value={formData.gender} onValueChange={(v) => setFormData({...formData, gender: v as Gender})} className="flex gap-10 bg-white/5 p-6 rounded-2xl border border-white/5">
                      <div className="flex items-center space-x-3">
                        <RadioGroupItem value="Male" id="m" className="border-primary" />
                        <Label htmlFor="m" className="font-black uppercase text-[10px] tracking-widest">Male</Label>
                      </div>
                      <div className="flex items-center space-x-3">
                        <RadioGroupItem value="Female" id="f" className="border-primary" />
                        <Label htmlFor="f" className="font-black uppercase text-[10px] tracking-widest">Female</Label>
                      </div>
                    </RadioGroup>
                  </div>

                  <DialogFooter className="pt-8 border-t border-white/5 gap-4">
                    <Button variant="ghost" onClick={() => setIsDialogOpen(false)} className="font-black uppercase text-[10px] tracking-widest h-14 text-white">Abort</Button>
                    <Button type="submit" disabled={saving} className="bg-primary text-white h-14 px-12 rounded-2xl shadow-xl shadow-primary/20 uppercase font-black text-[10px]">Confirm Enrollment</Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>

        <Tabs defaultValue="all" onValueChange={setActiveTab} className="w-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 mb-12">
            <TabsList className="bg-white/5 border border-white/5 h-16 rounded-[1.5rem] p-1 gap-1">
              <TabsTrigger value="all" className="rounded-2xl px-8 font-black text-[10px] uppercase tracking-widest">All Scholars</TabsTrigger>
              <TabsTrigger value="boys" className="rounded-2xl px-8 font-black text-[10px] uppercase tracking-widest">Boys</TabsTrigger>
              <TabsTrigger value="girls" className="rounded-2xl px-8 font-black text-[10px] uppercase tracking-widest">Girls</TabsTrigger>
            </TabsList>
            <div className="relative max-w-md w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input placeholder="Filter registry..." className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-bold text-sm" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {studentsLoading ? (
              <div className="col-span-full py-24 flex justify-center"><Loader2 className="animate-spin text-primary" size={48} /></div>
            ) : filteredStudents.length > 0 ? filteredStudents.map(student => (
              <Card key={student.id} className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-10 group transition-all hover:border-primary/50 shadow-2xl relative overflow-hidden">
                <div className="flex gap-8 mb-8">
                  <UserAvatar src={student.avatar} name={student.name} role="STUDENT" gender={student.gender} size="lg" className="ring-2 ring-primary/10" />
                  <div className="space-y-2">
                    <p className="font-black text-white uppercase italic text-lg leading-none">{student.name}</p>
                    <Badge className="bg-primary/10 text-primary border-primary/20 text-[8px] uppercase font-black px-2 py-0.5 rounded-lg">{student.className}</Badge>
                  </div>
                </div>
                <div className="pt-6 border-t border-white/5 flex items-center justify-between">
                  <div>
                     <p className="text-[8px] font-black uppercase text-muted-foreground mb-1">Fee Settlement</p>
                     <Badge variant="outline" className={cn("text-[9px] font-black uppercase border-none px-0", (student.paidFee || 0) >= (student.totalFee || 0) ? "text-green-500" : "text-amber-500")}>
                        {(student.paidFee || 0) >= (student.totalFee || 0) ? "Settled" : "Pending Balance"}
                     </Badge>
                  </div>
                  <BookOpen size={16} className="text-primary/20" />
                </div>
              </Card>
            )) : (
              <div className="col-span-full py-40 text-center bg-zinc-950/20 rounded-[3rem] border-2 border-dashed border-white/5">
                 <UserIcon className="text-white/5 mx-auto mb-6" size={80} />
                 <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20 italic">No scholars found in registry</p>
              </div>
            )}
          </div>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
