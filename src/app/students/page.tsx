'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Loader2, BookOpen, Link as LinkIcon, AlertCircle, RefreshCw } from 'lucide-react';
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

  // Loading timeout safety
  useEffect(() => {
    const timer = setTimeout(() => {
      if (studentsLoading && !students) setTimedOut(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, []);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isStaff = isAdmin || profileData?.role === 'TEACHER';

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

  const handleOpenDialog = (student?: Student) => {
    if (!isAdmin) return;
    if (student) {
      setEditingStudent(student);
      setFormData(student);
    } else {
      setEditingStudent(null);
      setFormData({ name: '', email: '', rollNumber: '', className: '', section: '', avatar: '', gender: 'Male' });
    }
    setIsDialogOpen(true);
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
    
    const payload = JSON.parse(JSON.stringify({
      ...formData,
      id: studentId,
      gender: formData.gender || 'Male'
    })) as Student;

    setDoc(docRef, payload, { merge: true })
      .then(() => {
        createAuditLog(editingStudent ? "Student Updated" : "Student Created", studentId, formData.email || 'N/A');
        toast({ title: "Updated", description: "Registry synchronized." });
        setIsDialogOpen(false);
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({ 
          path: docRef.path, operation: 'write', requestResourceData: payload 
        }));
      })
      .finally(() => setSaving(false));
  };

  const handleDeleteStudent = (student: Student) => {
    if (!db || !isAdmin) return;
    setSaving(true);
    
    const batch = writeBatch(db);
    batch.delete(doc(db, 'students', student.id));
    batch.delete(doc(db, 'users', student.id));
    
    batch.commit()
      .then(() => {
        createAuditLog("Student Purged", student.id, student.email || 'N/A');
        toast({ title: "Record Erased", description: "Identity purged from institutional registry." });
      })
      .catch((err: any) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: `/students/${student.id}`, operation: 'delete'
        }));
      })
      .finally(() => setSaving(false));
  };

  const handleOpenLinkDialog = (student: Student) => {
    setLinkingStudent(student);
    setSelectedParentId(student.parentId || '');
    setIsLinkDialogOpen(true);
  };

  const handleLinkParent = () => {
    if (!db || !linkingStudent || !selectedParentId) return;
    setSaving(true);

    const batch = writeBatch(db);
    batch.update(doc(db, 'students', linkingStudent.id), { parentId: selectedParentId });
    batch.update(doc(db, 'parents', selectedParentId), { studentIds: arrayUnion(linkingStudent.id) });
    batch.update(doc(db, 'users', selectedParentId), { studentIds: arrayUnion(linkingStudent.id) });

    batch.commit()
      .then(() => {
        createAuditLog("Parent Linkage Established", linkingStudent.id, linkingStudent.email || 'N/A');
        toast({ title: "Link Successful", description: "Relationship established." });
        setIsLinkDialogOpen(false);
      })
      .catch((err) => {
        toast({ variant: "destructive", title: "Linking Error", description: "Handshake failed." });
      })
      .finally(() => setSaving(false));
  };

  const filteredStudents = (students || []).filter(s => {
    const matchesSearch = s.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.rollNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.className?.toLowerCase().includes(searchTerm.toLowerCase());
    
    if (activeTab === 'boys') return matchesSearch && s.gender === 'Male';
    if (activeTab === 'girls') return matchesSearch && s.gender === 'Female';
    return matchesSearch;
  });

  if (userLoading || (studentsLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Registry...</p>
      </div>
    );
  }

  if (timedOut && !students) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <AlertCircle className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The student registry could not be reached. Verify your clearance.</p>
          <Button onClick={() => window.location.reload()} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
            <RefreshCw className="mr-2" size={16} /> Re-Sync Session
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User || { role: 'STUDENT' } as User}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
          <div>
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Student Registry</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Institutional Enrollment monitoring</p>
          </div>
          {isAdmin && (
            <Button onClick={() => handleOpenDialog()} className="font-black bg-primary hover:bg-primary/90 text-white rounded-xl uppercase tracking-widest text-[10px] h-11 px-8 shadow-lg shadow-primary/20">
              <Plus size={18} className="mr-2" /> Register Student
            </Button>
          )}
        </div>

        <Tabs defaultValue="all" onValueChange={setActiveTab} className="w-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 mb-8">
            <TabsList className="grid grid-cols-3 w-full sm:w-[300px] bg-white/5 border border-white/5 h-12 rounded-2xl p-1">
              <TabsTrigger value="all" className="rounded-xl font-black text-[10px] uppercase">All</TabsTrigger>
              <TabsTrigger value="boys" className="rounded-xl font-black text-[10px] uppercase">Boys</TabsTrigger>
              <TabsTrigger value="girls" className="rounded-xl font-black text-[10px] uppercase">Girls</TabsTrigger>
            </TabsList>
            
            <div className="relative max-w-md w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search Registry..." 
                className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white text-xs" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {filteredStudents.length > 0 ? filteredStudents.map(student => (
              <Card key={student.id} className="hover:border-primary/50 transition-all border-white/5 group bg-zinc-950/40 backdrop-blur-3xl rounded-[2.5rem] overflow-hidden shadow-2xl">
                <CardContent className="p-8">
                  <div className="flex justify-between items-start">
                    <div className="flex gap-6">
                      <UserAvatar 
                        src={student.avatar} 
                        name={student.name} 
                        role="STUDENT" 
                        gender={student.gender} 
                        size="lg" 
                        className="group-hover:scale-105 transition-transform"
                      />
                      <div>
                        <p className="font-black text-white uppercase italic text-lg leading-none mb-2">{student.name}</p>
                        <div className="flex flex-col text-[10px] text-muted-foreground gap-2 font-black uppercase tracking-widest opacity-70">
                          <span className="flex items-center gap-2">ID: <span className="text-primary">{student.rollNumber}</span></span>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge variant="secondary" className="bg-white/5 text-white border-none text-[8px] px-3 py-1 rounded-lg uppercase">{student.className}</Badge>
                            <Badge variant="outline" className="border-primary/20 text-primary text-[8px] px-3 py-1 rounded-lg uppercase">
                              {student.gender === 'Male' ? 'Boy' : 'Girl'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    </div>
                    {isAdmin && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-10 w-10 rounded-xl hover:bg-white/10 text-white transition-all">
                            <MoreVertical size={20} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-zinc-900 border-white/10 text-white rounded-2xl p-2 min-w-[160px] shadow-2xl">
                          <DropdownMenuItem onClick={() => handleOpenDialog(student)} className="gap-3 font-black uppercase text-[10px] h-10 rounded-xl">
                            <Edit2 size={16} className="text-primary" /> Edit Profile
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenLinkDialog(student)} className="gap-3 font-black uppercase text-[10px] h-10 rounded-xl">
                            <LinkIcon size={16} className="text-primary" /> Link Family
                          </DropdownMenuItem>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="gap-3 font-black uppercase text-[10px] h-10 rounded-xl text-primary hover:bg-primary/10">
                                <Trash2 size={16} /> Purge Record
                              </DropdownMenuItem>
                            </AlertDialogTrigger>
                            <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                              <AlertDialogHeader>
                                <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                                  <AlertCircle size={28} /> Permanent Purge
                                </AlertDialogTitle>
                                <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                  Erase <strong>{student.name}</strong> from the institutional registry? This action is irreversible and will purge all historical data.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter className="gap-3 mt-8">
                                <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeleteStudent(student)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-12 px-8 shadow-lg shadow-primary/20">Authorize Purge</AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </CardContent>
              </Card>
            )) : (
              <div className="col-span-full py-32 text-center bg-white/2 rounded-[3rem] border-2 border-dashed border-white/5">
                <BookOpen className="text-white/5 mx-auto mb-6" size={80} />
                <h3 className="font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20">No matching records</h3>
              </div>
            )}
          </div>
        </Tabs>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white p-8 max-w-lg">
          <DialogHeader><DialogTitle className="text-2xl font-black uppercase italic text-white tracking-tighter">Student Registry Detail</DialogTitle></DialogHeader>
          <div className="space-y-6 py-6">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Legal Full Name</Label>
              <Input value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white uppercase" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Gender Identity</Label>
              <RadioGroup value={formData.gender as string} onValueChange={(v) => setFormData({...formData, gender: v as Gender})} className="flex gap-10 bg-white/5 p-4 rounded-2xl border border-white/5">
                <div className="flex items-center space-x-3">
                  <RadioGroupItem value="Male" id="edit-g-boy" className="border-primary text-primary h-5 w-5" />
                  <Label htmlFor="edit-g-boy" className="font-black uppercase text-[10px] tracking-widest">Male</Label>
                </div>
                <div className="flex items-center space-x-3">
                  <RadioGroupItem value="Female" id="edit-g-girl" className="border-primary text-primary h-5 w-5" />
                  <Label htmlFor="edit-g-girl" className="font-black uppercase text-[10px] tracking-widest">Female</Label>
                </div>
              </RadioGroup>
            </div>
            <div className="grid grid-cols-2 gap-6">
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Roll Identifier</Label>
                <Input value={formData.rollNumber} onChange={e => setFormData({...formData, rollNumber: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-black font-mono text-primary uppercase" />
              </div>
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Class / Grade</Label>
                <Input value={formData.className} onChange={e => setFormData({...formData, className: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white uppercase" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Avatar Image URL</Label>
              <Input value={formData.avatar} onChange={e => setFormData({...formData, avatar: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white" placeholder="https://..." />
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white h-12">Abort</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] rounded-2xl px-10 h-12 shadow-xl shadow-primary/20">
              {saving ? <Loader2 className="animate-spin mr-2" /> : "Commit Registry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white p-8 max-w-lg">
          <DialogHeader><DialogTitle className="text-2xl font-black uppercase italic text-white tracking-tighter">Institutional Linkage</DialogTitle></DialogHeader>
          <div className="py-6 space-y-6">
            <Alert className="bg-primary/10 border-primary/20 text-primary rounded-2xl p-6">
              <LinkIcon className="h-5 w-5 text-primary" />
              <AlertTitle className="font-black uppercase text-[10px] tracking-widest mb-2">Family Association</AlertTitle>
              <AlertDescription className="text-[10px] font-bold opacity-80 uppercase tracking-tight leading-relaxed">
                Authorize family linkage for <strong>{linkingStudent?.name}</strong>. Linking ensures centralized institutional billing and presence reporting.
              </AlertDescription>
            </Alert>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Verified Parent Registry</Label>
              <select 
                className="w-full h-14 border border-white/10 bg-white/5 rounded-2xl px-6 text-[11px] font-black text-white outline-none focus:ring-2 focus:ring-primary uppercase transition-all"
                value={selectedParentId}
                onChange={(e) => setSelectedParentId(e.target.value)}
              >
                <option value="" className="bg-zinc-950">Select Authorized Guardian...</option>
                {parents?.map(p => (
                  <option key={p.id} value={p.id} className="bg-zinc-950">{p.name} ({p.email})</option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white h-12">Abort</Button>
            <Button onClick={handleLinkParent} disabled={saving || !selectedParentId} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] rounded-2xl px-10 h-12 shadow-xl shadow-primary/20">
              Authorize Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
