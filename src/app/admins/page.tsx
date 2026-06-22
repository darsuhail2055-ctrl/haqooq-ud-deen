'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Search, ShieldCheck, UserCog, Power, PowerOff, Trash2, 
  ShieldAlert, User as UserIcon, KeyRound, Clock, Shield,
  Users, GraduationCap, Heart, Loader2, Eraser, AlertCircle, RefreshCw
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
import { useRouter } from 'next/navigation';

export default function AdminsPage() {
  const { user: authUser, loading: authLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [activeRoleTab, setActiveRoleTab] = useState<string>('ALL');
  const [clearingLogs, setClearingLogs] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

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

  // Scalable Audit Log Query: Limit to 100 recent entries
  const logsQuery = useMemoFirebase(() => {
    if (!db || !isPrimaryAdmin) return null;
    return query(collection(db, 'logs'), orderBy('timestamp', 'desc'), limit(100));
  }, [db, isPrimaryAdmin]);
  const { data: logs } = useCollection<AuditLog>(logsQuery);

  useEffect(() => {
    if (!authLoading && !authUser) router.push('/');
  }, [authUser, authLoading, router]);

  // Loading safety
  useEffect(() => {
    const timer = setTimeout(() => {
      if (usersLoading && !users) setTimedOut(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, [usersLoading, !!users]);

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

  const handleDeleteLog = (logId: string) => {
    if (!db || !isPrimaryAdmin) return;
    deleteDoc(doc(db, 'logs', logId))
      .then(() => toast({ title: "Event Erased" }))
      .catch(() => errorEmitter.emit('permission-error', new FirestorePermissionError({ path: `/logs/${logId}`, operation: 'delete' })));
  };

  const handleClearAllLogs = () => {
    if (!db || !isPrimaryAdmin) return;
    setClearingLogs(true);
    getDocs(query(collection(db, 'logs')))
      .then((snap) => {
        const batch = writeBatch(db);
        snap.docs.forEach((doc) => batch.delete(doc.ref));
        return batch.commit();
      })
      .then(() => {
        createAuditLog("Registry Wipe", profile?.id || 'admin', profile?.email || 'admin');
        toast({ title: "Ledger Cleared", description: "Audit ledger reset." });
      })
      .finally(() => setClearingLogs(false));
  };

  if (authLoading || (profileLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Security Suite...</p>
      </div>
    );
  }

  if (timedOut && !profile) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The institutional registry could not be reached. Verify authorized clearance.</p>
          <Button onClick={() => window.location.reload()} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
            <RefreshCw className="mr-2" size={16} /> Re-Sync Session
          </Button>
        </div>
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
              className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl focus-visible:ring-primary text-white font-bold" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <Tabs defaultValue="ALL" onValueChange={setActiveRoleTab} className="w-full">
          <TabsList className="bg-white/5 border border-white/10 p-1 h-16 rounded-[1.5rem] w-full sm:w-auto overflow-x-auto gap-1">
            <TabsTrigger value="ALL" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <Users size={16} /> All
            </TabsTrigger>
            <TabsTrigger value="STAFF" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <ShieldCheck size={16} /> Staff
            </TabsTrigger>
            <TabsTrigger value="STUDENT" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <GraduationCap size={16} /> Students
            </TabsTrigger>
            <TabsTrigger value="PARENT" className="rounded-2xl px-8 font-black uppercase text-[10px] tracking-widest gap-2">
              <Heart size={16} /> Parents
            </TabsTrigger>
          </TabsList>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-12">
            <div className="lg:col-span-2 space-y-8">
              <Card className="border-white/5 bg-zinc-950/40 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl">
                <CardHeader className="p-10 border-b border-white/5 bg-white/2">
                  <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-4">
                    <UserCog className="text-primary" /> Institutional Registry
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {usersLoading ? (
                    <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={48} /></div>
                  ) : (
                    <div className="divide-y divide-white/5">
                      {filteredUsers.length > 0 ? filteredUsers.map((u) => (
                        <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-10 gap-8 hover:bg-white/5 transition-all group relative">
                          <div className="flex items-center gap-8">
                            <div className="w-16 h-16 rounded-[1.5rem] bg-primary/5 flex items-center justify-center text-primary border border-primary/10 relative overflow-hidden group-hover:scale-105 transition-all shadow-inner">
                              {u.avatar ? (
                                <img src={u.avatar} className="w-full h-full object-cover" alt="" />
                              ) : (
                                <UserIcon size={32} />
                              )}
                              {u.status === 'Inactive' && (
                                <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                                  <PowerOff size={24} className="text-primary" />
                                </div>
                              )}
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
                            {u.id !== authUser?.uid ? (
                              <>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button 
                                      size="sm" 
                                      variant="outline" 
                                      className="h-12 bg-white/5 border-white/10 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 text-white hover:bg-primary transition-all px-6"
                                      disabled={updatingId === u.id}
                                    >
                                      <KeyRound size={16} />
                                      Security Reset
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Security Authorization</AlertDialogTitle>
                                      <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                        Dispatch a password recovery link to <strong>{u.email}</strong>? All institutional recovery actions are permanently logged.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter className="gap-3 mt-8">
                                      <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-14">Abort</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleTriggerReset(u)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-14 px-10 shadow-lg shadow-primary/20">Authorize Dispatch</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>

                                <Button 
                                  size="sm" 
                                  variant={u.status === 'Inactive' ? 'default' : 'outline'} 
                                  onClick={() => handleUpdateStatus(u)}
                                  disabled={updatingId === u.id}
                                  className={cn(
                                    "h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 transition-all px-6",
                                    u.status === 'Inactive' ? "bg-primary text-white shadow-lg shadow-primary/20" : "bg-white/5 border-white/10 text-white hover:bg-white/10"
                                  )}
                                >
                                  {u.status === 'Inactive' ? <Power size={18} /> : <PowerOff size={18} />}
                                  {u.status === 'Inactive' ? 'Activate' : 'Suspend'}
                                </Button>

                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button size="sm" variant="destructive" disabled={updatingId === u.id} className="h-12 rounded-2xl font-black uppercase text-[10px] tracking-widest gap-2 shadow-lg shadow-primary/20 px-6">
                                      <Trash2 size={18} />
                                      Purge
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                                    <AlertDialogHeader>
                                      <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary">Permanent Purge</AlertDialogTitle>
                                      <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                                        Permanently erase <strong>{u.name}</strong> from the institutional registry? This action cannot be undone.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter className="gap-3 mt-8">
                                      <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-14">Abort</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleDeleteUser(u)} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-14 px-10 shadow-lg shadow-primary/20">Confirm Purge</AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </>
                            ) : (
                              <Badge className="bg-green-600 px-8 py-3 font-black uppercase text-[10px] tracking-widest rounded-2xl shadow-lg shadow-green-600/20 italic">Active Session</Badge>
                            )}
                          </div>
                        </div>
                      )) : (
                        <div className="py-32 text-center">
                          <Users size={64} className="mx-auto text-white/5 mb-6" />
                          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20">No matching identities found</p>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="space-y-8">
              <Card className="border-white/5 bg-zinc-950/60 rounded-[3rem] overflow-hidden backdrop-blur-3xl border border-white/5 shadow-2xl">
                <CardHeader className="p-10 border-b border-white/5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <CardTitle className="text-xl font-black text-white italic uppercase tracking-tight flex items-center gap-4">
                        <Clock className="text-primary" /> Audit Log
                      </CardTitle>
                      <CardDescription className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground opacity-50">Event Registry</CardDescription>
                    </div>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon" className="rounded-2xl text-primary hover:bg-primary/10 h-12 w-12 transition-all">
                          <Eraser size={24} />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white">
                        <AlertDialogHeader>
                          <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter text-primary flex items-center gap-3">
                            <AlertCircle size={28} /> Registry Wipe
                          </AlertDialogTitle>
                          <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest mt-3 leading-relaxed">
                            Clear all security events from the institutional ledger? This action is permanent.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="gap-3 mt-8">
                          <AlertDialogCancel className="bg-white/5 border-none text-white rounded-2xl font-black uppercase text-[10px] h-14">Abort</AlertDialogCancel>
                          <AlertDialogAction onClick={handleClearAllLogs} className="bg-primary hover:bg-primary/90 rounded-2xl font-black uppercase text-[10px] text-white h-14 px-10 shadow-lg shadow-primary/20">Authorize Wipe</AlertDialogAction>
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
                          <div key={log.id} className="p-8 hover:bg-white/5 transition-colors group relative">
                            <div className="flex justify-between items-start gap-6 pr-14">
                              <div>
                                <p className="text-[10px] font-black text-primary uppercase tracking-[0.2em] mb-2 italic">{log.action}</p>
                                <div className="space-y-1.5 opacity-80">
                                  <p className="text-[9px] font-black text-white uppercase">Actor: <span className="text-muted-foreground italic">{log.actorName}</span></p>
                                  <p className="text-[9px] font-black text-white uppercase">Target: <span className="text-muted-foreground italic">{log.targetEmail}</span></p>
                                  <p className="text-[8px] font-black text-white/30 uppercase mt-4 tracking-widest">{format(new Date(log.timestamp), 'MMM d, HH:mm:ss')}</p>
                                </div>
                              </div>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-10 w-10 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-primary hover:bg-primary/10 absolute top-8 right-8"
                                onClick={() => handleDeleteLog(log.id)}
                              >
                                <Trash2 size={16} />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-32 text-center">
                        <Shield size={64} className="mx-auto text-white/5 mb-6" />
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20">No Security Events</p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="border-none bg-primary p-10 rounded-[3rem] text-white shadow-2xl shadow-primary/20 overflow-hidden relative group">
                <div className="absolute -right-12 -top-12 w-48 h-48 bg-white/10 rounded-full blur-3xl group-hover:scale-110 transition-transform duration-1000" />
                <ShieldAlert size={56} className="mb-8 opacity-40 animate-pulse" />
                <h3 className="text-3xl font-black uppercase italic tracking-tighter mb-4 leading-none">High Clearance Authority</h3>
                <p className="text-[11px] font-black uppercase tracking-[0.1em] opacity-80 leading-relaxed max-w-xs">
                  Administrative actions are authoritative, permanent, and recorded in the institutional registry.
                </p>
              </Card>
            </div>
          </div>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
