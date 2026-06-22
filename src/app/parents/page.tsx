
'use client';

import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Mail, Phone, User as UserIcon, Loader2, AlertTriangle, ShieldCheck, AlertCircle } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { collection, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { Parent, User, AuditLog } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

export default function ParentsPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingParent, setEditingParent] = useState<Parent | null>(null);
  const [saving, setSaving] = useState(false);
  
  const [formData, setFormData] = useState<Partial<Parent>>({
    name: '',
    email: '',
    phone: '',
    studentIds: [],
  });

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isTeacher = profileData?.role === 'TEACHER';
  const isStaff = isAdmin || isTeacher;

  const parentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'parents');
  }, [db, isStaff]);

  const { data: parents, loading: loadingParents } = useCollection<Parent>(parentsQuery);

  const filteredParents = (parents || []).filter(p => 
    p.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
    p.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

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

  const handleOpenDialog = (parent?: Parent) => {
    if (!isAdmin) return;
    if (parent) {
      setEditingParent(parent);
      setFormData(parent);
    } else {
      setEditingParent(null);
      setFormData({ name: '', email: '', phone: '', studentIds: [] });
    }
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    if (!db || !isAdmin) return;
    if (!formData.name || !formData.email) {
      toast({ variant: "destructive", title: "Validation Error", description: "Name and Email are required." });
      return;
    }

    setSaving(true);
    const parentId = editingParent?.id || `p_${Date.now()}`;
    const docRef = doc(db, 'parents', parentId);
    
    const payload = {
      ...formData,
      id: parentId,
      studentIds: formData.studentIds || [],
    } as Parent;

    setDoc(docRef, payload, { merge: true })
      .then(() => {
        createAuditLog(editingParent ? "Parent Updated" : "Parent Registered", parentId, formData.email || 'N/A');
        toast({ title: editingParent ? "Parent Updated" : "Parent Registered", description: `${formData.name} is now in the system.` });
        setIsDialogOpen(false);
      })
      .catch(async (err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path,
          operation: editingParent ? 'update' : 'create',
          requestResourceData: payload,
        }));
      })
      .finally(() => setSaving(false));
  };

  const handleDeleteParent = async (parent: Parent) => {
    if (!db || !isAdmin) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'parents', parent.id));
      batch.delete(doc(db, 'users', parent.id));
      await createAuditLog("Parent Purged", parent.id, parent.email || 'N/A');
      await batch.commit();
      toast({ title: "Guardian Record Erased" });
    } catch (err: any) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: `/parents/${parent.id}`,
        operation: 'delete',
      }));
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || profileLoading) return <div className="flex items-center justify-center h-screen bg-black"><Loader2 className="animate-spin text-primary" /></div>;

  if (!isStaff) {
    return (
      <DashboardLayout user={profileData as User || { role: 'STUDENT' }}>
        <div className="max-w-2xl mx-auto mt-12 text-center space-y-6">
          <div className="w-20 h-20 bg-primary/10 text-primary rounded-3xl flex items-center justify-center mx-auto border border-primary/20 shadow-2xl">
            <AlertTriangle size={40} />
          </div>
          <div className="space-y-2">
            <h2 className="text-3xl font-black uppercase italic text-white tracking-tighter">Identity Restricted</h2>
            <p className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest">Administrative Clearance Required</p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Parent Network</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Verified Institutional Guardians</p>
          </div>
          {isAdmin && (
            <Button className="font-black uppercase tracking-widest text-[10px] bg-primary hover:bg-primary/90 text-white h-12 px-8 rounded-2xl shadow-xl shadow-primary/20" onClick={() => handleOpenDialog()}>
              <Plus size={18} className="mr-2" /> Register Guardian
            </Button>
          )}
        </div>

        <Card className="border-white/5 bg-zinc-950/40 rounded-3xl overflow-hidden backdrop-blur-xl">
          <div className="p-8 border-b border-white/5">
            <div className="relative max-w-sm">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search Guardian Registry..." 
                className="pl-12 h-12 bg-white/5 border-white/10 rounded-xl focus-visible:ring-primary font-bold text-white text-xs" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>
          <CardContent className="p-8">
            {loadingParents ? (
              <div className="flex justify-center py-20 text-white"><Loader2 className="animate-spin text-primary" size={32} /></div>
            ) : filteredParents.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                {filteredParents.map((parent) => (
                  <Card key={parent.id} className="border-white/5 hover:border-primary/50 group transition-all bg-white/5 rounded-3xl overflow-hidden backdrop-blur-sm">
                    <CardContent className="p-6">
                      <div className="flex items-start justify-between">
                        <div className="flex gap-4">
                          <Avatar className="w-16 h-16 border-2 border-primary/20 rounded-2xl">
                            <AvatarImage src={parent.avatar || 'https://picsum.photos/seed/parent-hq/150/150'} data-ai-hint="parent profile" />
                            <AvatarFallback className="bg-primary/5 text-primary font-black uppercase italic"><UserIcon size={24} /></AvatarFallback>
                          </Avatar>
                          <div className="space-y-1.5">
                            <h3 className="font-black text-white uppercase italic text-sm">{parent.name}</h3>
                            <div className="flex flex-col gap-1.5 mt-2">
                              <span className="flex items-center gap-2 text-[10px] text-muted-foreground font-bold tracking-tight">
                                <Mail size={12} className="text-primary/60" /> {parent.email}
                              </span>
                              {parent.phone && (
                                <span className="flex items-center gap-2 text-[10px] text-muted-foreground font-bold tracking-tight">
                                  <Phone size={12} className="text-primary/60" /> {parent.phone}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {isAdmin && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-xl opacity-30 group-hover:opacity-100 transition-opacity text-white hover:bg-white/10">
                                <MoreVertical size={16} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="bg-zinc-900 border-white/10 text-white">
                              <DropdownMenuItem className="gap-2 font-bold uppercase text-[10px]" onClick={() => handleOpenDialog(parent)}><Edit2 size={14} /> Update</DropdownMenuItem>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="gap-2 text-primary font-bold uppercase text-[10px]"><Trash2 size={14} /> Purge Record</DropdownMenuItem>
                                </AlertDialogTrigger>
                                <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                  <AlertDialogHeader>
                                    <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                                      <AlertCircle size={28} /> Guardian Purge
                                    </AlertDialogTitle>
                                    <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                      Erase <strong>{parent.name}</strong> from the institutional network? This will sever all links to students and permanently delete the guardian's access.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter className="gap-3 mt-8">
                                    <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => handleDeleteParent(parent)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-12 px-8 shadow-lg shadow-primary/20">Authorize Purge</AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                      <div className="mt-6 pt-6 border-t border-white/5 flex items-center justify-between">
                        <div className="flex flex-col gap-1">
                          <span className="text-[9px] text-muted-foreground font-black uppercase tracking-widest opacity-60">Verified Linkage</span>
                          <span className="text-xs font-black text-primary italic tracking-tighter">{parent.studentIds?.length || 0} Dependents</span>
                        </div>
                        {parent.studentIds && parent.studentIds.length > 0 && (
                          <div className="w-8 h-8 rounded-full bg-green-600/10 flex items-center justify-center text-green-600">
                            <ShieldCheck size={18} />
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="text-center py-24 bg-white/2 rounded-3xl border-2 border-dashed border-white/5 flex flex-col items-center">
                <UserIcon className="text-white/5 mb-6" size={80} />
                <h3 className="font-black uppercase tracking-widest text-muted-foreground opacity-20">No guardians registered</h3>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <DialogHeader>
            <DialogTitle className="text-xl font-black uppercase italic text-white">{editingParent ? 'Update Guardian Profile' : 'Register Guardian'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-6 py-6">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Legal Full Name</Label>
              <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Primary Email Identity</Label>
              <Input type="email" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Contact Registry</Label>
              <Input value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} className="h-11 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white">Abort</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] h-12 px-8 rounded-xl shadow-lg">
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
              {editingParent ? 'Sync Changes' : 'Confirm Registration'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
