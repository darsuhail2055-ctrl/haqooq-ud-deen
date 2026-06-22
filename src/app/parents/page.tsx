'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Plus, MoreVertical, Edit2, Trash2, Mail, Phone, User as UserIcon, Loader2, AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { collection, doc, setDoc, writeBatch } from 'firebase/firestore';
import { Parent, User, AuditLog } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useRouter } from 'next/navigation';

export default function ParentsPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingParent, setEditingParent] = useState<Parent | null>(null);
  const [saving, setSaving] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push('/');
  }, [user, authLoading, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (loadingParents && !parents) setTimedOut(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, []);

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

  const [formData, setFormData] = useState<Partial<Parent>>({
    name: '',
    email: '',
    phone: '',
    studentIds: [],
    avatar: '',
  });

  const handleOpenDialog = (parent?: Parent) => {
    if (!isAdmin) return;
    if (parent) {
      setEditingParent(parent);
      setFormData(parent);
    } else {
      setEditingParent(null);
      setFormData({ name: '', email: '', phone: '', studentIds: [], avatar: '' });
    }
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    if (!db || !isAdmin) return;
    if (!formData.name || !formData.email) {
      toast({ variant: "destructive", title: "Validation Error", description: "Identity required." });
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
        toast({ title: editingParent ? "Updated" : "Registered", description: `${formData.name} synchronized.` });
        setIsDialogOpen(false);
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path, operation: 'write', requestResourceData: payload,
        }));
      })
      .finally(() => setSaving(false));
  };

  const handleDeleteParent = (parent: Parent) => {
    if (!db || !isAdmin) return;
    setSaving(true);
    
    const batch = writeBatch(db);
    batch.delete(doc(db, 'parents', parent.id));
    batch.delete(doc(db, 'users', parent.id));
    
    batch.commit()
      .then(() => {
        createAuditLog("Parent Purged", parent.id, parent.email || 'N/A');
        toast({ title: "Guardian Record Erased", description: "Registry purged." });
      })
      .catch(() => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: `/parents/${parent.id}`, operation: 'delete',
        }));
      })
      .finally(() => setSaving(false));
  };

  if (authLoading || (loadingParents && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Network...</p>
      </div>
    );
  }

  if (timedOut && !parents) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <AlertCircle className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The guardian registry could not be reached. Verify institutional clearance.</p>
          <Button onClick={() => window.location.reload()} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
            <RefreshCw className="mr-2" size={16} /> Re-Sync Session
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData as User || { role: 'STUDENT' } as User}>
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

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
          <div className="p-8 border-b border-white/5 bg-white/2">
            <div className="relative max-w-sm">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
              <Input 
                placeholder="Search Guardian Registry..." 
                className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl focus-visible:ring-primary font-bold text-white text-xs" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>
          <CardContent className="p-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
              {filteredParents.length > 0 ? filteredParents.map((parent) => (
                <Card key={parent.id} className="border-white/5 hover:border-primary/50 group transition-all bg-white/5 rounded-[2rem] overflow-hidden backdrop-blur-sm shadow-xl">
                  <CardContent className="p-8">
                    <div className="flex items-start justify-between">
                      <div className="flex gap-6">
                        <UserAvatar 
                          src={parent.avatar} 
                          name={parent.name} 
                          role="PARENT" 
                          size="lg" 
                          className="group-hover:scale-105 transition-transform"
                        />
                        <div className="space-y-2">
                          <h3 className="font-black text-white uppercase italic text-base leading-none">{parent.name}</h3>
                          <div className="flex flex-col gap-2 mt-4">
                            <span className="flex items-center gap-2 text-[10px] text-muted-foreground font-black uppercase tracking-tight opacity-70">
                              <Mail size={12} className="text-primary" /> {parent.email}
                            </span>
                            {parent.phone && (
                              <span className="flex items-center gap-2 text-[10px] text-muted-foreground font-black uppercase tracking-tight opacity-70">
                                <Phone size={12} className="text-primary" /> {parent.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {isAdmin && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-10 w-10 rounded-xl opacity-30 group-hover:opacity-100 transition-opacity text-white hover:bg-white/10">
                              <MoreVertical size={20} />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="bg-zinc-900 border-white/10 text-white rounded-2xl p-2 min-w-[160px] shadow-2xl">
                            <DropdownMenuItem className="gap-3 font-black uppercase text-[10px] h-10 rounded-xl" onClick={() => handleOpenDialog(parent)}>
                              <Edit2 size={16} className="text-primary" /> Update Profile
                            </DropdownMenuItem>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <button className="w-full text-left flex items-center gap-3 px-2 py-2 text-primary font-black uppercase text-[10px] h-10 rounded-xl hover:bg-primary/10 transition-colors">
                                  <Trash2 size={16} /> Purge Record
                                </button>
                              </AlertDialogTrigger>
                              <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                <AlertDialogHeader>
                                  <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                                    <AlertCircle size={28} /> Guardian Purge
                                  </AlertDialogTitle>
                                  <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                    Erase <strong>{parent.name}</strong> from the institutional network? This action is permanent and only the Head Admin can authorize.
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
                    <div className="mt-8 pt-8 border-t border-white/5 flex items-center justify-between">
                      <div className="flex flex-col gap-1">
                        <span className="text-[9px] text-muted-foreground font-black uppercase tracking-widest opacity-40">Verified Linkage</span>
                        <span className="text-xs font-black text-primary italic tracking-tighter">{parent.studentIds?.length || 0} Dependents</span>
                      </div>
                      {parent.studentIds && parent.studentIds.length > 0 && (
                        <div className="w-10 h-10 rounded-2xl bg-green-600/10 flex items-center justify-center text-green-600 shadow-lg shadow-green-600/5">
                          <ShieldCheck size={20} />
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )) : (
                <div className="col-span-full text-center py-32 bg-white/2 rounded-[3rem] border-2 border-dashed border-white/5">
                  <UserIcon className="text-white/5 mx-auto mb-6" size={80} />
                  <h3 className="font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20">No guardians registered</h3>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white p-8 max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black uppercase italic text-white tracking-tighter">{editingParent ? 'Update Guardian Profile' : 'Register Guardian'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-6 py-8">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Legal Full Name</Label>
              <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white uppercase" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Primary Email Identity</Label>
              <Input type="email" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Contact Registry</Label>
              <Input value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white uppercase" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Avatar Image URL</Label>
              <Input value={formData.avatar} onChange={(e) => setFormData({...formData, avatar: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-2xl font-bold text-white" placeholder="https://..." />
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} disabled={saving} className="font-black uppercase text-[10px] tracking-widest text-white h-12">Abort</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90 text-white font-black uppercase tracking-widest text-[10px] h-12 px-10 rounded-2xl shadow-xl shadow-primary/20">
              {saving ? <Loader2 className="animate-spin mr-2" /> : editingParent ? 'Sync Changes' : 'Confirm Registration'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
