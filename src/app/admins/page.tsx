'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { 
  Search, ShieldCheck, UserCog, Power, PowerOff, Trash2, 
  ShieldAlert, User as UserIcon, KeyRound, Clock, Shield,
  Users, GraduationCap, Heart, Loader2, Eraser, AlertCircle, RefreshCw,
  Link as LinkIcon, Unlink, CheckCircle2
} from 'lucide-react';
import { collection, doc, updateDoc, writeBatch, query, orderBy, limit, setDoc, deleteDoc, getDocs, where } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { User, AuditLog, UserStatus, Student } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { useRouter } from 'next/navigation';

export default function AdminsPage() {
  const { user: authUser, loading: authLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>('REGISTRY');
  const [clearingLogs, setClearingLogs] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  // Linkage State
  const [parentEmailSearch, setParentEmailSearch] = useState('');
  const [selectedParent, setSelectedParent] = useState<User | null>(null);
  const [studentRollSearch, setStudentRollSearch] = useState('');
  const [linking, setLinking] = useState(false);

  const profileRef = useMemoFirebase(() => {
    if (!db || !authUser) return null;
    return doc(db, 'users', authUser.uid);
  }, [db, authUser]);
  const { data: profile, loading: profileLoading } = useDoc<User>(profileRef);

  const isPrimaryAdmin = profile?.role === 'PRIMARY_ADMIN';

  const usersQuery = useMemoFirebase(() => {
    if (!db || !isPrimaryAdmin) return null;
    return collection(db, 'users');
  }, [db, isPrimaryAdmin]);
  
  const { data: users, loading: usersLoading } = useCollection<User>(usersQuery);

  const logsQuery = useMemoFirebase(() => {
    if (!db || !isPrimaryAdmin) return null;
    return query(collection(db, 'logs'), orderBy('timestamp', 'desc'), limit(100));
  }, [db, isPrimaryAdmin]);
  const { data: logs } = useCollection<AuditLog>(logsQuery);

  useEffect(() => {
    if (!authLoading && !authUser) router.push('/');
  }, [authUser, authLoading, router]);

  const createAuditLog = (action: string, targetId: string, targetEmail: string) => {
    if (!db || !profile) return;
    const logId = `log_${Date.now()}`;
    const logData: AuditLog = {
      id: logId,
      actorId: profile.id,
      actorName: profile.name,
      targetId: targetId,
      targetEmail: targetEmail,
      action,
      timestamp: new Date().toISOString()
    };
    setDoc(doc(db, 'logs', logId), logData);
  };

  const handleUpdateStatus = (user: User) => {
    if (!db || !isPrimaryAdmin) return;
    const currentStatus = user.status || 'Active';
    const nextStatus: UserStatus = currentStatus === 'Inactive' ? 'Active' : 'Inactive';
    
    setUpdatingId(user.id);
    const userRef = doc(db, 'users', user.id);
    
    updateDoc(userRef, { status: nextStatus })
      .then(() => {
        createAuditLog(`Status updated: ${currentStatus} -> ${nextStatus}`, user.id, user.email);
        toast({ title: "Status Synchronized", description: `Account ${nextStatus === 'Active' ? 'Activated' : 'Suspended'}.` });
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: userRef.path, operation: 'update', requestResourceData: { status: nextStatus }
        }));
      })
      .finally(() => setUpdatingId(null));
  };

  const handleTriggerReset = (targetUser: User) => {
    if (!auth || !isPrimaryAdmin) return;
    setUpdatingId(targetUser.id);
    sendPasswordResetEmail(auth, targetUser.email)
      .then(() => {
        createAuditLog("Security Recovery Dispatched", targetUser.id, targetUser.email);
        toast({ title: "Security Dispatch Sent", description: "Instructions dispatched." });
      })
      .catch(() => {
        toast({ variant: "destructive", title: "Dispatch Failed", description: "Identity unreachable." });
      })
      .finally(() => setUpdatingId(null));
  };

  const handleDeleteUser = (user: User) => {
    if (!db || !isPrimaryAdmin) return;
    if (user.id === authUser?.uid) {
      toast({ variant: "destructive", title: "Access Denied", description: "Self-purge prohibited." });
      return;
    }

    setUpdatingId(user.id);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', user.id));
    if (user.role === 'STUDENT') batch.delete(doc(db, 'students', user.id));
    if (user.role === 'PARENT') batch.delete(doc(db, 'parents', user.id));
    
    batch.commit()
      .then(() => {
        createAuditLog("Identity Purged", user.id, user.email);
        toast({ title: "Identity Erased", description: "Records purged from institucional registry." });
      })
      .catch(() => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: `/users/${user.id}`, operation: 'delete'
        }));
      })
      .finally(() => setUpdatingId(null));
  };

  // Linkage Functions
  const findParent = () => {
    if (!users || !parentEmailSearch) return;
    const parent = users.find(u => u.email.toLowerCase() === parentEmailSearch.toLowerCase() && u.role === 'PARENT');
    if (parent) {
      setSelectedParent(parent);
    } else {
      toast({ variant: "destructive", title: "Identity Not Found", description: "No guardian registry found with this email." });
    }
  };

  const linkStudent = async () => {
    if (!db || !selectedParent || !studentRollSearch) return;
    setLinking(true);
    try {
      const q = query(collection(db, 'students'), where('rollNumber', '==', studentRollSearch.toUpperCase()));
      const snap = await getDocs(q);
      if (snap.empty) {
        toast({ variant: "destructive", title: "Scholar Not Found", description: "Verify the Roll ID registry." });
        return;
      }

      const student = snap.docs[0].data() as Student;
      if (selectedParent.studentIds?.includes(student.id)) {
        toast({ title: "Linkage Exists", description: "Identity already associated with this guardian." });
        return;
      }

      const batch = writeBatch(db);
      const parentRef = doc(db, 'users', selectedParent.id);
      const studentRef = doc(db, 'students', student.id);
      
      const newStudentIds = [...(selectedParent.studentIds || []), student.id];
      batch.update(parentRef, { studentIds: newStudentIds });
      batch.update(studentRef, { parentId: selectedParent.id });
      
      await batch.commit();
      
      setSelectedParent(prev => prev ? { ...prev, studentIds: newStudentIds } : null);
      createAuditLog("Scholar Linked to Guardian", student.id, selectedParent.email);
      toast({ title: "Identity Synchronized", description: `${student.name} linked to ${selectedParent.name}.` });
      setStudentRollSearch('');
    } catch (e) {
      toast({ variant: "destructive", title: "Handshake Failed" });
    } finally {
      setLinking(false);
    }
  };

  const unlinkStudent = async (studentId: string) => {
    if (!db || !selectedParent) return;
    setLinking(true);
    try {
      const batch = writeBatch(db);
      const parentRef = doc(db, 'users', selectedParent.id);
      const studentRef = doc(db, 'students', studentId);
      
      const newStudentIds = (selectedParent.studentIds || []).filter(id => id !== studentId);
      batch.update(parentRef, { studentIds: newStudentIds });
      batch.update(studentRef, { parentId: null });
      
      await batch.commit();
      setSelectedParent(prev => prev ? { ...prev, studentIds: newStudentIds } : null);
      createAuditLog("Scholar Link Severed", studentId, selectedParent.email);
      toast({ title: "Registry Severed", description: "Identity association removed." });
    } catch (e) {
      toast({ variant: "destructive", title: "Operation Failed" });
    } finally {
      setLinking(false);
    }
  };

  if (authLoading || (profileLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Security Suite...</p>
      </div>
    );
  }

  if (!isPrimaryAdmin) {
    return (
      <DashboardLayout user={profile as User || { role: 'STUDENT' } as User}>
        <Alert variant="destructive" className="max-w-2xl mx-auto mt-10 border-primary bg-primary/10 rounded-[2rem] p-8 shadow-2xl">
          <ShieldAlert className="h-8 w-8 mb-4" />
          <AlertTitle className="font-black uppercase italic text-2xl tracking-tighter mb-2">High Clearance Required</AlertTitle>
          <AlertDescription className="text-xs font-bold uppercase tracking-tight opacity-70 leading-relaxed">
            Only the Head Administrator can access the institutional security and identity registry.
          </AlertDescription>
        </Alert>
      </DashboardLayout>
    );
  }

  const filteredUsers = (users || []).filter(u => 
    u.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
    u.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <h1 className="text-4xl font-black text-white tracking-tighter italic uppercase">Security Center</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest mt-2">Institutional Oversight & Identity Control</p>
          </div>
        </div>

        <Tabs defaultValue="REGISTRY" onValueChange={setActiveTab} className="w-full">
          <TabsList className="bg-white/5 border border-white/10 p-1 h-16 rounded-[1.5rem] w-full sm:w-auto overflow-x-auto gap-1">
            <TabsTrigger value="REGISTRY" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <UserCog size={16} /> Registry
            </TabsTrigger>
            <TabsTrigger value="LINKAGE" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <LinkIcon size={16} /> Linkage Command
            </TabsTrigger>
            <TabsTrigger value="AUDIT" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <Clock size={16} /> Security Audit
            </TabsTrigger>
          </TabsList>

          <TabsContent value="REGISTRY" className="mt-12 space-y-8 animate-in fade-in duration-500">
             <div className="relative max-w-sm w-full">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                <Input 
                  placeholder="Filter identity registry..." 
                  className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl focus-visible:ring-primary text-white font-bold" 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <Card className="border-white/5 bg-zinc-950/40 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
                <CardContent className="p-0">
                  {usersLoading ? (
                    <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={48} /></div>
                  ) : (
                    <div className="divide-y divide-white/5">
                      {filteredUsers.length > 0 ? filteredUsers.map((u) => (
                        <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-10 gap-8 hover:bg-white/5 transition-all group relative">
                          <div className="flex items-center gap-8">
                            <div className="w-16 h-16 rounded-[1.5rem] bg-primary/5 flex items-center justify-center text-primary border border-primary/10 relative overflow-hidden group-hover:scale-105 transition-all">
                              {u.avatar ? <img src={u.avatar} className="w-full h-full object-cover" alt="" /> : <UserIcon size={32} />}
                              {u.status === 'Inactive' && <div className="absolute inset-0 bg-black/70 flex items-center justify-center"><PowerOff size={24} className="text-primary" /></div>}
                            </div>
                            <div>
                              <div className="flex items-center gap-4 mb-2">
                                <p className="font-black text-white uppercase italic text-lg leading-none">{u.name}</p>
                                <Badge variant={u.role === 'PRIMARY_ADMIN' ? 'default' : 'outline'} className="text-[9px] font-black uppercase tracking-widest px-4 py-1.5 rounded-xl border-white/10">
                                  {u.role?.replace('_', ' ')}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-muted-foreground font-black tracking-widest uppercase opacity-50">{u.email}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            {u.id !== authUser?.uid && (
                              <>
                                <Button size="sm" variant="outline" onClick={() => handleUpdateStatus(u)} disabled={updatingId === u.id} className="h-12 rounded-2xl font-black uppercase text-[10px] px-6 bg-white/5 border-white/10 text-white">
                                  {u.status === 'Inactive' ? <Power size={18} className="mr-2" /> : <PowerOff size={18} className="mr-2" />}
                                  {u.status === 'Inactive' ? 'Activate' : 'Suspend'}
                                </Button>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button size="sm" variant="destructive" className="h-12 rounded-2xl font-black uppercase text-[10px] px-6">Purge</Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-xl font-black uppercase">Permanent Purge</AlertDialogTitle>
                                      <AlertDialogDescription className="text-[10px] font-bold uppercase text-muted-foreground">Erase {u.name} from institutional records? This is irreversible.</AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel className="bg-white/5 border-none text-white rounded-xl">Abort</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleDeleteUser(u)} className="bg-primary text-white rounded-xl">Confirm Purge</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </>
                            )}
                          </div>
                        </div>
                      )) : <div className="py-20 text-center"><p className="text-[10px] font-black uppercase text-muted-foreground opacity-20">Registry Empty</p></div>}
                    </div>
                  )}
                </CardContent>
              </Card>
          </TabsContent>

          <TabsContent value="LINKAGE" className="mt-12 space-y-8 animate-in fade-in duration-500">
             <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
                <Card className="bg-zinc-950/40 border-white/5 rounded-[3rem] p-10 shadow-2xl border">
                   <CardHeader className="p-0 mb-10">
                      <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-4">
                         <Heart className="text-primary" /> Guardian Identity Lookup
                      </CardTitle>
                      <CardDescription className="text-[9px] font-black uppercase text-muted-foreground mt-2">Identify a parent registry to manage linked scholars.</CardDescription>
                   </CardHeader>
                   <div className="space-y-6">
                      <div className="flex gap-4">
                         <Input 
                            placeholder="parent@identity.com" 
                            className="h-14 bg-white/5 border-white/10 rounded-2xl text-white font-bold"
                            value={parentEmailSearch}
                            onChange={(e) => setParentEmailSearch(e.target.value)}
                         />
                         <Button onClick={findParent} className="h-14 bg-primary text-white px-8 rounded-2xl font-black uppercase text-[10px]">Verify</Button>
                      </div>
                      
                      {selectedParent && (
                        <div className="p-8 bg-white/2 rounded-[2rem] border border-primary/20 space-y-8 animate-in zoom-in-95">
                           <div className="flex items-center gap-6">
                              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center text-primary font-black text-xl italic uppercase">
                                 {selectedParent.name[0]}
                              </div>
                              <div>
                                 <p className="font-black text-white uppercase italic text-lg">{selectedParent.name}</p>
                                 <p className="text-[10px] font-bold text-muted-foreground uppercase">{selectedParent.email}</p>
                              </div>
                           </div>
                           <div className="space-y-4">
                              <p className="text-[9px] font-black text-primary uppercase tracking-widest">Scholar Enrollment Linkage</p>
                              <div className="flex gap-4">
                                 <Input 
                                    placeholder="Enter Roll ID..." 
                                    className="h-12 bg-white/5 border-white/10 rounded-xl text-white font-bold uppercase"
                                    value={studentRollSearch}
                                    onChange={(e) => setStudentRollSearch(e.target.value)}
                                 />
                                 <Button onClick={linkStudent} disabled={linking} className="bg-primary text-white h-12 rounded-xl px-6 font-black uppercase text-[9px] shadow-lg shadow-primary/20">
                                    {linking ? <Loader2 className="animate-spin" /> : <LinkIcon size={16} />}
                                 </Button>
                              </div>
                           </div>
                        </div>
                      )}
                   </div>
                </Card>

                <Card className="bg-zinc-950/40 border-white/5 rounded-[3rem] p-10 shadow-2xl border">
                   <CardHeader className="p-0 mb-10">
                      <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-4">
                         <GraduationCap className="text-primary" /> Current Linkage Registry
                      </CardTitle>
                      <CardDescription className="text-[9px] font-black uppercase text-muted-foreground mt-2">Identity relationships associated with the selected guardian.</CardDescription>
                   </CardHeader>
                   <div className="space-y-4 max-h-[500px] overflow-y-auto custom-scrollbar pr-4">
                      {selectedParent ? (
                         (selectedParent.studentIds || []).length > 0 ? (
                           selectedParent.studentIds?.map((sid) => (
                             <LinkedStudentRow key={sid} studentId={sid} onUnlink={unlinkStudent} />
                           ))
                         ) : <div className="py-20 text-center opacity-20"><p className="text-[10px] font-black uppercase">No Linked Scholars</p></div>
                      ) : <div className="py-20 text-center opacity-10"><Shield size={64} className="mx-auto mb-4" /><p className="text-[9px] font-black uppercase tracking-widest">Verify Guardian Identity to List Scholars</p></div>}
                   </div>
                </Card>
             </div>
          </TabsContent>

          <TabsContent value="AUDIT" className="mt-12 space-y-8 animate-in fade-in duration-500">
              <Card className="bg-zinc-950/40 border-white/5 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl border">
                <CardHeader className="p-10 border-b border-white/5">
                   <CardTitle className="text-xl font-black text-white italic uppercase flex items-center gap-4">
                      <Clock className="text-primary" /> Institutional Event Ledger
                   </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="max-h-[600px] overflow-y-auto custom-scrollbar">
                    {logs && logs.length > 0 ? (
                      <div className="divide-y divide-white/5">
                        {logs.map((log) => (
                          <div key={log.id} className="p-8 hover:bg-white/5 transition-colors group relative">
                            <div className="flex justify-between items-start">
                              <div>
                                <p className="text-[10px] font-black text-primary uppercase mb-2 italic">{log.action}</p>
                                <div className="space-y-1 opacity-80">
                                  <p className="text-[9px] font-black text-white uppercase">Actor: <span className="text-muted-foreground">{log.actorName}</span></p>
                                  <p className="text-[9px] font-black text-white uppercase">Target: <span className="text-muted-foreground">{log.targetEmail}</span></p>
                                  <p className="text-[8px] font-black text-white/30 uppercase mt-4">{format(new Date(log.timestamp), 'MMM d, HH:mm:ss')}</p>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <div className="py-32 text-center text-white/10 uppercase font-black text-[10px]">Ledger Empty</div>}
                  </div>
                </CardContent>
              </Card>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}

function LinkedStudentRow({ studentId, onUnlink }: { studentId: string, onUnlink: (id: string) => void }) {
  const db = useFirestore();
  const studentRef = useMemoFirebase(() => db ? doc(db, 'students', studentId) : null, [db, studentId]);
  const { data: student } = useDoc<Student>(studentRef);

  if (!student) return null;

  return (
    <div className="flex items-center justify-between p-6 bg-white/5 rounded-2xl border border-white/5 group hover:border-primary/30 transition-all">
       <div className="flex items-center gap-6">
          <div className="w-12 h-12 rounded-xl bg-primary/5 flex items-center justify-center text-primary font-black uppercase text-xs italic">
             {student.name[0]}
          </div>
          <div>
             <p className="font-black text-white uppercase italic text-sm">{student.name}</p>
             <p className="text-[9px] font-bold text-muted-foreground uppercase">Roll: {student.rollNumber} • {student.className}</p>
          </div>
       </div>
       <AlertDialog>
          <AlertDialogTrigger asChild>
             <Button variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl">
                <Unlink size={16} />
             </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="bg-zinc-950 border-white/10 text-white rounded-3xl">
             <AlertDialogHeader>
                <AlertDialogTitle className="text-xl font-black uppercase italic">Sever Identity Link?</AlertDialogTitle>
                <AlertDialogDescription className="text-xs font-bold uppercase text-muted-foreground">This will remove scholar access from the guardian registry. Irreversible.</AlertDialogDescription>
             </AlertDialogHeader>
             <AlertDialogFooter>
                <AlertDialogCancel className="bg-white/5 border-none text-white rounded-xl">Abort</AlertDialogCancel>
                <AlertDialogAction onClick={() => onUnlink(studentId)} className="bg-primary text-white rounded-xl">Confirm Severance</AlertDialogAction>
             </AlertDialogFooter>
          </AlertDialogContent>
       </AlertDialog>
    </div>
  );
}
