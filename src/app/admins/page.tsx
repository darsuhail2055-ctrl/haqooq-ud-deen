
'use client';

import { useState } from 'react';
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
  Users, GraduationCap, Heart, Loader2, Eraser, AlertCircle
} from 'lucide-react';
import { collection, doc, updateDoc, writeBatch, query, orderBy, limit, setDoc, deleteDoc, getDocs } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { User, AuditLog, UserStatus } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

export default function AdminsPage() {
  const { user: authUser, loading: authLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [activeRoleTab, setActiveRoleTab] = useState<string>('ALL');
  const [clearingLogs, setClearingLogs] = useState(false);

  const profileRef = useMemoFirebase(() => {
    if (!db || !authUser) return null;
    return doc(db, 'users', authUser.uid);
  }, [db, authUser]);
  const { data: profile, loading: profileLoading } = useDoc<User>(profileRef);

  const isPrimaryAdmin = profile?.role === 'PRIMARY_ADMIN';

  const usersQuery = useMemoFirebase(() => {
    if (!db || !isPrimaryAdmin || profileLoading || !profile) return null;
    return collection(db, 'users');
  }, [db, isPrimaryAdmin, !!profile]);
  
  const { data: users, loading: usersLoading } = useCollection<User>(usersQuery);

  const logsQuery = useMemoFirebase(() => {
    if (!db || !isPrimaryAdmin) return null;
    return query(collection(db, 'logs'), orderBy('timestamp', 'desc'), limit(100));
  }, [db, isPrimaryAdmin]);
  const { data: logs } = useCollection<AuditLog>(logsQuery);

  const createAuditLog = async (action: string, targetId: string, targetEmail: string) => {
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
          path: userRef.path,
          operation: 'update',
          requestResourceData: { status: nextStatus }
        }));
      })
      .finally(() => setUpdatingId(null));
  };

  const handleTriggerReset = async (targetUser: User) => {
    if (!auth || !isPrimaryAdmin) return;
    setUpdatingId(targetUser.id);
    try {
      await sendPasswordResetEmail(auth, targetUser.email);
      await createAuditLog("Security Recovery Dispatched", targetUser.id, targetUser.email);
      toast({ 
        title: "Security Dispatch Sent", 
        description: `Reset instructions dispatched to ${targetUser.email}.` 
      });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Dispatch Failed", description: "Identity unreachable." });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteUser = async (user: User) => {
    if (!db || !isPrimaryAdmin) return;
    if (user.id === authUser?.uid) {
      toast({ variant: "destructive", title: "Access Denied", description: "Self-purge prohibited." });
      return;
    }

    setUpdatingId(user.id);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', user.id));
      if (user.role === 'STUDENT') {
        batch.delete(doc(db, 'students', user.id));
      } else if (user.role === 'PARENT') {
        batch.delete(doc(db, 'parents', user.id));
      }
      await createAuditLog("Identity Purged", user.id, user.email);
      await batch.commit();
      toast({ title: "Identity Erased", description: "Records purged from institutional registry." });
    } catch (err: any) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: `/users/${user.id}`,
        operation: 'delete'
      }));
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!db || !isPrimaryAdmin) return;
    try {
      await deleteDoc(doc(db, 'logs', logId));
      toast({ title: "Event Erased", description: "Audit record removed from ledger." });
    } catch (err: any) {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: `/logs/${logId}`,
        operation: 'delete'
      }));
    }
  };

  const handleClearAllLogs = async () => {
    if (!db || !isPrimaryAdmin) return;
    setClearingLogs(true);
    try {
      const q = query(collection(db, 'logs'));
      const snap = await getDocs(q);
      const batch = writeBatch(db);
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      await createAuditLog("Registry Wipe", profile?.id || 'admin', profile?.email || 'admin');
      toast({ title: "Ledger Cleared", description: "All security logs have been archived and erased." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Wipe Failed", description: "Could not clear registry logs." });
    } finally {
      setClearingLogs(false);
    }
  };

  if (authLoading || profileLoading) return <div className="flex items-center justify-center h-screen bg-black"><Loader2 className="animate-spin text-primary" size={48} /></div>;

  if (!isPrimaryAdmin) {
    return (
      <DashboardLayout user={profile as User || { role: 'STUDENT' }}>
        <Alert variant="destructive" className="max-w-2xl mx-auto mt-10 border-primary bg-primary/10">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle className="font-black uppercase italic">High Clearance Required</AlertTitle>
          <AlertDescription className="text-xs font-bold uppercase tracking-tight">
            Only the Head Administrator can access the institutional security suite.
          </AlertDescription>
        </Alert>
      </DashboardLayout>
    );
  }

  const filteredUsers = (users || []).filter(u => {
    const matchesSearch = u.name?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          u.email?.toLowerCase().includes(searchTerm.toLowerCase());
    
    if (activeRoleTab === 'ALL') return matchesSearch;
    if (activeRoleTab === 'STAFF') return matchesSearch && (u.role === 'PRIMARY_ADMIN' || u.role === 'TEACHER');
    return matchesSearch && u.role === activeRoleTab;
  });

  return (
    <DashboardLayout user={profile as User}>
      <div className="space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <h1 className="text-4xl font-black text-white tracking-tighter italic uppercase">Security Center</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest mt-2">Institutional Oversight & Identity Control</p>
          </div>
          <div className="relative max-w-sm w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
            <Input 
              placeholder="Filter identity registry..." 
              className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl focus-visible:ring-primary text-white font-bold" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <Tabs defaultValue="ALL" onValueChange={setActiveRoleTab} className="w-full">
          <TabsList className="bg-white/5 border border-white/10 p-1 h-14 rounded-2xl w-full sm:w-auto overflow-x-auto">
            <TabsTrigger value="ALL" className="rounded-xl px-6 font-black uppercase text-[10px] tracking-widest gap-2">
              <Users size={14} /> All
            </TabsTrigger>
            <TabsTrigger value="STAFF" className="rounded-xl px-6 font-black uppercase text-[10px] tracking-widest gap-2">
              <ShieldCheck size={14} /> Staff
            </TabsTrigger>
            <TabsTrigger value="STUDENT" className="rounded-xl px-6 font-black uppercase text-[10px] tracking-widest gap-2">
              <GraduationCap size={14} /> Students
            </TabsTrigger>
            <TabsTrigger value="PARENT" className="rounded-xl px-6 font-black uppercase text-[10px] tracking-widest gap-2">
              <Heart size={14} /> Parents
            </TabsTrigger>
          </TabsList>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
            <div className="lg:col-span-2 space-y-8">
              <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
                <CardHeader className="p-8 border-b border-white/5 bg-white/2">
                  <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-3">
                    <UserCog className="text-primary" /> Institutional Registry
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {usersLoading ? (
                    <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={48} /></div>
                  ) : (
                    <div className="divide-y divide-white/5">
                      {filteredUsers.length > 0 ? filteredUsers.map((u) => (
                        <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-8 gap-8 hover:bg-white/5 transition-all group">
                          <div className="flex items-center gap-6">
                            <div className="w-16 h-16 rounded-3xl bg-primary/5 flex items-center justify-center text-primary border border-primary/10 relative overflow-hidden group-hover:scale-105 transition-all">
                              {u.avatar ? (
                                <img src={u.avatar} className="w-full h-full object-cover" alt="" />
                              ) : (
                                <UserIcon size={32} />
                              )}
                              {u.status === 'Inactive' && (
                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                  <PowerOff size={24} className="text-primary" />
                                </div>
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-3 mb-1.5">
                                <p className="font-black text-white uppercase italic text-lg leading-none">{u.name}</p>
                                <Badge variant={u.role === 'PRIMARY_ADMIN' ? 'default' : 'outline'} className="text-[9px] font-black uppercase tracking-widest px-3 py-1 rounded-xl">
                                  {u.role?.replace('_', ' ')}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-muted-foreground font-bold tracking-widest uppercase opacity-60">{u.email}</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            {u.id !== authUser?.uid ? (
                              <>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button 
                                      size="sm" 
                                      variant="outline" 
                                      className="h-11 bg-white/5 border-white/10 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 text-white hover:bg-primary"
                                      disabled={updatingId === u.id}
                                    >
                                      <KeyRound size={16} />
                                      Security Recovery
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Security Authorization</AlertDialogTitle>
                                      <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3">
                                        Dispatch a password recovery link to <strong>{u.email}</strong>? All institutional recovery actions are permanently logged.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter className="gap-3 mt-8">
                                      <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleTriggerReset(u)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-12 px-8 shadow-lg shadow-primary/20">Authorize Dispatch</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>

                                <Button 
                                  size="sm" 
                                  variant={u.status === 'Inactive' ? 'default' : 'outline'} 
                                  onClick={() => handleUpdateStatus(u)}
                                  disabled={updatingId === u.id}
                                  className={cn(
                                    "h-11 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 transition-all",
                                    u.status === 'Inactive' ? "bg-primary text-white shadow-lg shadow-primary/20" : "bg-white/5 border-white/10 text-white hover:bg-white/10"
                                  )}
                                >
                                  {u.status === 'Inactive' ? <Power size={16} /> : <PowerOff size={16} />}
                                  {u.status === 'Inactive' ? 'Activate' : 'Suspend'}
                                </Button>

                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button size="sm" variant="destructive" disabled={updatingId === u.id} className="h-11 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 shadow-lg shadow-primary/20">
                                      <Trash2 size={16} />
                                      Purge
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary">Permanent Purge</AlertDialogTitle>
                                      <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                        Permanently erase <strong>{u.name}</strong> from the institutional registry? All academic and attendance history will be lost.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter className="gap-3 mt-8">
                                      <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleDeleteUser(u)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-12 px-8 shadow-lg shadow-primary/20">Confirm Purge</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </>
                            ) : (
                              <Badge className="bg-green-600 px-6 py-2.5 font-black uppercase text-[10px] tracking-widest rounded-2xl shadow-lg shadow-green-600/20 italic">Active Session</Badge>
                            )}
                          </div>
                        </div>
                      )) : (
                        <div className="py-24 text-center">
                          <Users size={48} className="mx-auto text-white/5 mb-4" />
                          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20">No matching identities found</p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="space-y-8">
              <Card className="border-white/5 bg-zinc-950/60 rounded-[2.5rem] overflow-hidden backdrop-blur-3xl border border-white/5 shadow-2xl">
                <CardHeader className="p-8 border-b border-white/5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-3">
                        <Clock className="text-primary" /> Audit Log
                      </CardTitle>
                      <CardDescription className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground opacity-60">Permanent Event Registry</CardDescription>
                    </div>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon" className="rounded-xl text-primary hover:bg-primary/10 h-10 w-10">
                          <Eraser size={20} />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                        <AlertDialogHeader>
                          <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                            <AlertCircle size={28} /> Registry Wipe
                          </AlertDialogTitle>
                          <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                            Clear all security events from the institutional ledger? This action is permanent and only the Head Admin can authorize a registry archive.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="gap-3 mt-8">
                          <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                          <AlertDialogAction onClick={handleClearAllLogs} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-12 px-8 shadow-lg shadow-primary/20">Authorize Wipe</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="max-h-[600px] overflow-y-auto custom-scrollbar">
                    {logs && logs.length > 0 ? (
                      <div className="divide-y divide-white/5">
                        {logs.map((log) => (
                          <div key={log.id} className="p-6 hover:bg-white/5 transition-colors group relative">
                            <div className="flex justify-between items-start gap-4 pr-12">
                              <div>
                                <p className="text-[10px] font-black text-primary uppercase tracking-[0.15em] mb-1.5">{log.action}</p>
                                <div className="flex flex-col gap-1">
                                  <p className="text-[9px] font-bold text-white uppercase opacity-90">Actor: <span className="text-muted-foreground italic">{log.actorName}</span></p>
                                  <p className="text-[9px] font-bold text-white uppercase opacity-90">Target: <span className="text-muted-foreground italic">{log.targetEmail}</span></p>
                                  <p className="text-[8px] font-black text-white/30 uppercase mt-2 tracking-widest">{format(new Date(log.timestamp), 'MMM d, HH:mm:ss')}</p>
                                </div>
                              </div>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-8 w-8 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-primary hover:bg-primary/10 absolute top-6 right-6"
                                onClick={() => handleDeleteLog(log.id)}
                              >
                                <Trash2 size={14} />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-24 text-center">
                        <Shield size={48} className="mx-auto text-white/5 mb-4" />
                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-20">No Security Events</p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="border-none bg-primary p-8 rounded-[2.5rem] text-white shadow-2xl shadow-primary/20 overflow-hidden relative group">
                <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform" />
                <ShieldAlert size={48} className="mb-6 opacity-40" />
                <h3 className="text-2xl font-black uppercase italic tracking-tighter mb-2">High Authority</h3>
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] opacity-80 leading-relaxed">
                  Administrative actions are permanent and recorded in the institutional ledger. Exercise high discretion.
                </p>
              </Card>
            </div>
          </div>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
