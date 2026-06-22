'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Loader2, BookOpen, Link as LinkIcon, AlertCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { collection, doc, setDoc, arrayUnion, writeBatch } from 'firebase/firestore';
import { Student, User, Parent, Gender, AuditLog } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useRouter } from 'next/navigation';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function StudentsPage() {
  const { user, loading: userLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [linkingStudent, setLinkingStudent] = useState<Student | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedParentId, setSelectedParentId] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!userLoading && !user) router.push('/');
  }, [user, userLoading, router]);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isTeacher = profileData?.role === 'TEACHER';
  const isStaff = isAdmin || isTeacher;

  // Security Redirect: Students/Parents cannot access registry
  useEffect(() => {
    if (!profileLoading && profileData && !isStaff) {
      router.replace('/dashboard');
    }
  }, [profileData, profileLoading, isStaff, router]);

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'students');
  }, [db, isStaff]);

  const parentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'parents');
  }, [db, isStaff]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);
  const { data: parents } = useCollection<Parent>(parentsQuery);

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

  const [formData, setFormData] = useState<Partial<Student>>({
    name: '',
    email: '',
    rollNumber: '',
    className: '',
    section: '',
    avatar: '',
    gender: 'Male',
  });

  const handleSave = () => {
    if (!db || !isAdmin) return;
    if (!formData.name || !formData.className || !formData.gender) {
      toast({ variant: "destructive", title: "Error", description: "Mandatory fields missing." });
      return;
    }

    setSaving(true);
    const studentId = editingStudent?.id || `s_${Date.now()}`;
    const docRef = doc(db, 'students', studentId);
    const payload = { ...formData, id: studentId } as Student;

    setDoc(docRef, payload, { merge: true })
      .then(() => {
        createAuditLog(editingStudent ? "Student Updated" : "Student Created", studentId, formData.email || 'N/A');
        toast({ title: "Updated", description: "Registry synchronized." });
        setIsDialogOpen(false);
      })
      .finally(() => setSaving(false));
  };

  if (userLoading || profileLoading || (profileData && !isStaff)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Registry Access...</p>
      </div>
    );
  }

  const filteredStudents = (students || []).filter(s => {
    const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase());
    if (activeTab === 'boys') return matchesSearch && s.gender === 'Male';
    if (activeTab === 'girls') return matchesSearch && s.gender === 'Female';
    return matchesSearch;
  });

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
          <div>
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Student Registry</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Institutional Enrollment monitoring</p>
          </div>
          {isAdmin && (
            <Button onClick={() => setIsDialogOpen(true)} className="bg-primary text-white h-11 px-8 rounded-xl uppercase font-black text-[10px]">
              <Plus size={18} className="mr-2" /> Register Student
            </Button>
          )}
        </div>

        <Tabs defaultValue="all" onValueChange={setActiveTab} className="w-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 mb-8">
            <TabsList className="bg-white/5 border border-white/5 h-12 rounded-2xl p-1">
              <TabsTrigger value="all" className="rounded-xl font-black text-[10px] uppercase">All</TabsTrigger>
              <TabsTrigger value="boys" className="rounded-xl font-black text-[10px] uppercase">Boys</TabsTrigger>
              <TabsTrigger value="girls" className="rounded-xl font-black text-[10px] uppercase">Girls</TabsTrigger>
            </TabsList>
            <div className="relative max-w-md w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input placeholder="Search Registry..." className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl text-white text-xs" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {filteredStudents.map(student => (
              <Card key={student.id} className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8 group transition-all hover:border-primary/50">
                <div className="flex justify-between items-start">
                  <div className="flex gap-6">
                    <UserAvatar src={student.avatar} name={student.name} role="STUDENT" gender={student.gender} size="lg" />
                    <div>
                      <p className="font-black text-white uppercase italic text-lg leading-none mb-2">{student.name}</p>
                      <Badge variant="outline" className="text-primary border-primary/20 text-[8px] uppercase">{student.className}</Badge>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
