
'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Loader2, BookOpen, Link as LinkIcon, Users, AlertCircle } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { collection, doc, setDoc, deleteDoc, updateDoc, arrayUnion, writeBatch } from 'firebase/firestore';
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
  
  const [formData, setFormData] = useState<Partial<Student>>({
    name: '',
    email: '',
    rollNumber: '',
    className: '',
    section: '',
    avatar: '',
    gender: 'Male',
  });

  useEffect(() => {
    if (!userLoading && !user) {
      router.push('/');
    }
  }, [user, userLoading, router]);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isStaff = isAdmin || profileData?.role === 'TEACHER';

  const studentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff || profileLoading || !profileData) return null;
    return collection(db, 'students');
  }, [db, isStaff, profileLoading, profileData]);

  const parentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff || profileLoading || !profileData) return null;
    return collection(db, 'parents');
  }, [db, isStaff, profileLoading, profileData]);

  const { data: students, loading: studentsLoading } = useCollection<Student>(studentsQuery);
  const { data: parents } = useCollection<Parent>(parentsQuery);

  const createAuditLog = async (action: string, targetId: string, targetEmail: string) => {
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

  const handleOpenLinkDialog = (student: Student) => {
    setLinkingStudent(student);
    setSelectedParentId(student.parentId || '');
    setIsLinkDialogOpen(true);
  };

  const handleSave = () => {
    if (!db || !isAdmin) return;
    if (!formData.name || !formData.className || !formData.gender) {
      toast({ variant: "destructive", title: "Error", description: "Name, Class, and Gender are mandatory." });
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
        toast({ title: "Updated", description: "Student record synced." });
        setIsDialogOpen(false);
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({ 
          path: docRef.path, 
          operation: 'write', 
          requestResourceData: payload 
        }));
      })
      .finally(() => setSaving(false));
  };

  const handleDeleteStudent = async (student: Student) => {
    if (!db || !isAdmin) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'students', student.id));
      batch.delete(doc(db, 'users', student.id));
      await createAuditLog("Student Purged", student.id, student.email || 'N/A');
      await batch.commit();
      toast({ title: "Record Erased", description: "Student purged from institutional registry." });
    } catch (err: any) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: `/students/${student.id}`,
        operation: 'delete'
      }));
    } finally {
      setSaving(false);
    }
  };

  const handleLinkParent = () => {
    if (!db || !linkingStudent || !selectedParentId) return;
    setSaving(true);

    const studentRef = doc(db, 'students', linkingStudent.id);
    const parentRef = doc(db, 'parents', selectedParentId);
    const parentUserRef = doc(db, 'users', selectedParentId);

    const updateStudent = updateDoc(studentRef, { parentId: selectedParentId });
    const updateParentRecord = updateDoc(parentRef, { studentIds: arrayUnion(linkingStudent.id) });
    const updateUserProfile = updateDoc(parentUserRef, { 
      studentIds: arrayUnion(linkingStudent.id), 
      role: 'PARENT' 
    });

    Promise.all([updateStudent, updateParentRecord, updateUserProfile])
      .then(() => {
        createAuditLog("Parent Linkage Established", linkingStudent.id, linkingStudent.email || 'N/A');
        toast({ title: "Link Successful", description: "Relationship established." });
        setIsLinkDialogOpen(false);
      })
      .catch((err) => {
        toast({ variant: "destructive", title: "Linking Error", description: err.message });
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

  if (userLoading || profileLoading) return <div className="flex items-center justify-center h-screen"><Loader2 className="animate-spin text-primary" /></div>;

  if (!user) return null;

  return (
    <DashboardLayout user={profileData as User || { role: 'STUDENT' }}>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-primary italic uppercase tracking-tighter">Student Registry</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Institutional Enrollment Monitoring</p>
          </div>
          {isAdmin && (
            <Button onClick={() => handleOpenDialog()} className="font-bold bg-primary hover:bg-primary/90 text-white rounded-xl uppercase tracking-widest text-[10px] h-11 px-6">
              <Plus size={18} className="mr-2" /> Add Record
            </Button>
          )}
        </div>

        <Tabs defaultValue="all" onValueChange={setActiveTab} className="w-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <TabsList className="grid grid-cols-3 w-full sm:w-[300px] bg-white/5 border border-white/5">
              <TabsTrigger value="all" className="data-[state=active]:bg-primary data-[state=active]:text-white uppercase font-black text-[10px]">All</TabsTrigger>
              <TabsTrigger value="boys" className="data-[state=active]:bg-primary data-[state=active]:text-white uppercase font-black text-[10px]">Boys</TabsTrigger>
              <TabsTrigger value="girls" className="data-[state=active]:bg-primary data-[state=active]:text-white uppercase font-black text-[10px]">Girls</TabsTrigger>
            </TabsList>
            
            <div className="relative max-w-md w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search Registry..." 
                className="pl-10 h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white text-xs" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <Card className="border-none shadow-sm bg-zinc-950/40">
            <CardContent className="p-6">
              {studentsLoading ? (
                <div className="flex justify-center py-12 text-white"><Loader2 className="animate-spin text-primary" /></div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredStudents.map(student => (
                    <Card key={student.id} className="hover:border-primary/50 transition-all border-white/5 group bg-white/5 backdrop-blur-sm rounded-3xl overflow-hidden">
                      <CardContent className="p-5">
                        <div className="flex justify-between items-start">
                          <div className="flex gap-4">
                            <Avatar className="w-16 h-16 border-2 border-primary/20 rounded-2xl">
                              <AvatarImage 
                                src={student.avatar || (student.gender === 'Female' ? 'https://picsum.photos/seed/student-girl-hq/150/150' : 'https://picsum.photos/seed/student-boy-hq/150/150')} 
                                data-ai-hint="student profile"
                              />
                              <AvatarFallback className="bg-primary/5 text-primary font-black uppercase">{student.name[0]}</AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-black text-white uppercase italic text-sm">{student.name}</p>
                              <div className="flex flex-col text-[10px] text-muted-foreground mt-2 gap-1.5 font-bold uppercase tracking-widest">
                                <span>ID: <span className="font-mono text-primary">{student.rollNumber}</span></span>
                                <div className="flex items-center gap-2">
                                  <Badge variant="secondary" className="bg-white/10 text-white border-none text-[8px] px-2 py-0.5 rounded-lg">{student.className}</Badge>
                                  <Badge variant="outline" className="border-primary/20 text-primary text-[8px] px-2 py-0.5 rounded-lg">
                                    {student.gender === 'Male' ? 'Boy' : 'Girl'}
                                  </Badge>
                                </div>
                              </div>
                            </div>
                          </div>
                          {isAdmin && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-xl hover:bg-white/10 text-white">
                                  <MoreVertical size={16} />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="bg-zinc-900 border-white/10 text-white">
                                <DropdownMenuItem onClick={() => handleOpenDialog(student)} className="gap-2 font-bold uppercase text-[10px]">
                                  <Edit2 size={14} /> Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenLinkDialog(student)} className="gap-2 font-bold uppercase text-[10px]">
                                  <LinkIcon size={14} /> Link Parent
                                </DropdownMenuItem>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="gap-2 font-bold uppercase text-[10px] text-primary">
                                      <Trash2 size={14} /> Purge Record
                                    </DropdownMenuItem>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                                        <AlertCircle size={28} /> Permanent Purge
                                      </AlertDialogTitle>
                                      <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                        Erase <strong>{student.name}</strong> from the institutional registry? This action is irreversible and will purge all linked attendance and fee history.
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
                  ))}
                </div>
              )}
              {!studentsLoading && filteredStudents.length === 0 && (
                <div className="text-center py-24 bg-white/2 rounded-3xl border-2 border-dashed border-white/5 flex flex-col items-center">
                  <BookOpen className="text-white/5 mb-6" size={80} />
                  <h3 className="font-black uppercase tracking-widest text-muted-foreground opacity-20">No matching records</h3>
                </div>
              )}
            </CardContent>
          </Card>
        </Tabs>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <DialogHeader><DialogTitle className="text-xl font-black uppercase italic text-white">Student Profile</DialogTitle></DialogHeader>
          <div className="space-y-6 py-6">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Legal Full Name</Label>
              <Input value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Gender</Label>
              <RadioGroup value={formData.gender as string} onValueChange={(v) => setFormData({...formData, gender: v as Gender})} className="flex gap-8">
                <div className="flex items-center space-x-3">
                  <RadioGroupItem value="Male" id="edit-g-boy" className="border-primary text-primary" />
                  <Label htmlFor="edit-g-boy" className="font-black uppercase text-xs">Boy</Label>
                </div>
                <div className="flex items-center space-x-3">
                  <RadioGroupItem value="Female" id="edit-g-girl" className="border-primary text-primary" />
                  <Label htmlFor="edit-g-girl" className="font-black uppercase text-xs">Girl</Label>
                </div>
              </RadioGroup>
            </div>
            <div className="grid grid-cols-2 gap-6">
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Roll Identifier</Label>
                <Input value={formData.rollNumber} onChange={e => setFormData({...formData, rollNumber: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold font-mono text-primary" />
              </div>
              <div className="grid gap-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Grade Level</Label>
                <Input value={formData.className} onChange={e => setFormData({...formData, className: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white">Abort</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] rounded-xl px-8">
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : "Update Registry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <DialogHeader><DialogTitle className="text-xl font-black uppercase italic text-white">Institutional Linkage</DialogTitle></DialogHeader>
          <div className="py-6 space-y-6">
            <Alert className="bg-primary/5 border-primary/20 text-primary">
              <LinkIcon className="h-4 w-4 text-primary" />
              <AlertTitle className="font-black uppercase text-xs">Security Verification</AlertTitle>
              <AlertDescription className="text-[10px] font-bold opacity-80 uppercase tracking-tight">
                Authorize family linkage for <strong>{linkingStudent?.name}</strong>.
              </AlertDescription>
            </Alert>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Verified Parent Registry</Label>
              <select 
                className="w-full h-11 border border-white/10 bg-white/5 rounded-xl px-4 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-primary"
                value={selectedParentId}
                onChange={(e) => setSelectedParentId(e.target.value)}
              >
                <option value="" className="bg-zinc-900">Select Parent Identity...</option>
                {parents?.map(p => (
                  <option key={p.id} value={p.id} className="bg-zinc-900">{p.name} ({p.email})</option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsLinkDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white">Abort</Button>
            <Button onClick={handleLinkParent} disabled={saving || !selectedParentId} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] rounded-xl px-8">
              Confirm Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
