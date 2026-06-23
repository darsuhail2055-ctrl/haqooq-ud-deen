'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc, useAuth } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { 
  Search, Plus, Loader2, ShieldCheck, Heart, User as UserIcon, 
  Trash2, MoreVertical, Edit2, ShieldAlert, RefreshCw, LogOut 
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { doc, collection, deleteDoc, writeBatch } from 'firebase/firestore';
import { Parent, User } from '@/lib/types';
import { useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { signOut } from 'firebase/auth';
import { 
  AlertDialog, 
  AlertDialogAction, 
  AlertDialogCancel, 
  AlertDialogContent, 
  AlertDialogDescription, 
  AlertDialogFooter, 
  AlertDialogHeader, 
  AlertDialogTitle, 
  AlertDialogTrigger 
} from '@/components/ui/alert-dialog';

export default function ParentsPage() {
  const { user, loading: authLoading } = useUser();
  const auth = useAuth();
  const db = useFirestore();
  const router = useRouter();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push('/');
  }, [user, authLoading, router]);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  // Watchdog Timer
  useEffect(() => {
    const timer = setTimeout(() => {
      if (profileLoading && !profileData) setTimedOut(true);
    }, 10000);
    return () => clearTimeout(timer);
  }, [profileLoading, !!profileData]);

  const isStaff = profileData?.role === 'PRIMARY_ADMIN' || profileData?.role === 'TEACHER';
  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';

  // Security Redirect
  useEffect(() => {
    if (!profileLoading && profileData && !isStaff) {
      router.replace('/dashboard');
    }
  }, [profileData, profileLoading, isStaff, router]);

  const parentsQuery = useMemoFirebase(() => {
    if (!db || !isStaff) return null;
    return collection(db, 'parents');
  }, [db, isStaff]);
  
  const { data: parents, loading: loadingParents } = useCollection<Parent>(parentsQuery);

  const handleDeleteParent = (parentId: string, parentEmail: string) => {
    if (!db || !isAdmin) return;
    setDeletingId(parentId);
    
    const batch = writeBatch(db);
    batch.delete(doc(db, 'parents', parentId));
    batch.delete(doc(db, 'users', parentId));
    
    batch.commit()
      .then(() => {
        toast({ title: "Guardian Purged", description: "Identity removed from institutional registry." });
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: `/parents/${parentId}`, operation: 'delete'
        }));
      })
      .finally(() => setDeletingId(null));
  };

  if (authLoading || (profileLoading && !timedOut)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Establishing Identity Link...</p>
      </div>
    );
  }

  if (timedOut && !profileData) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center gap-8">
        <ShieldAlert className="text-primary animate-pulse" size={80} />
        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-black uppercase text-white tracking-tighter italic">Handshake Timeout</h2>
          <p className="text-xs text-muted-foreground font-bold uppercase tracking-widest leading-relaxed">The institutional registry could not be reached. Verify authorized clearance.</p>
          <div className="flex flex-col gap-3 pt-4">
             <Button onClick={() => window.location.reload()} className="bg-primary text-white h-14 w-full rounded-2xl font-black uppercase tracking-widest text-[10px]">
               <RefreshCw className="mr-2" size={16} /> Re-Sync Session
             </Button>
             <Button variant="ghost" className="text-muted-foreground font-black uppercase tracking-widest text-[10px]" onClick={() => signOut(auth!)}>
               <LogOut className="mr-2" size={14} /> Exit Session
             </Button>
          </div>
        </div>
      </div>
    );
  }

  const filteredParents = (parents || []).filter(p => 
    p.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            <h1 className="text-3xl md:text-4xl font-black text-white italic uppercase tracking-tighter">Parent Network</h1>
            <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Verified Institutional Guardians</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
          <Input 
            placeholder="Search Guardian Registry..." 
            className="pl-12 h-14 bg-white/5 border-white/10 rounded-2xl text-white font-bold text-sm focus-visible:ring-primary" 
            value={searchTerm} 
            onChange={(e) => setSearchTerm(e.target.value)} 
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredParents.map(parent => (
            <Card key={parent.id} className="bg-zinc-950/40 border-white/5 rounded-[2.5rem] p-10 hover:border-primary/20 transition-all group shadow-2xl backdrop-blur-3xl">
              <div className="flex justify-between items-start mb-8">
                <div className="flex gap-6">
                  <UserAvatar src={parent.avatar} name={parent.name} role="PARENT" size="lg" className="ring-2 ring-primary/10 group-hover:ring-primary/30 transition-all" />
                  <div className="space-y-1">
                    <h3 className="font-black text-white uppercase italic text-lg leading-none">{parent.name}</h3>
                    <p className="text-[9px] text-muted-foreground font-bold uppercase tracking-widest">{parent.email}</p>
                  </div>
                </div>
                
                {isAdmin && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-primary rounded-xl h-10 w-10 bg-white/5">
                        <Trash2 size={16} />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-[2rem] text-white">
                      <AlertDialogHeader>
                        <AlertDialogTitle className="text-2xl font-black uppercase italic tracking-tighter">Permanent Purge</AlertDialogTitle>
                        <AlertDialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest leading-relaxed mt-4">
                          Permanently erase <strong>{parent.name}</strong> from the institutional registry? All guardian access will be revoked immediately.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter className="gap-4 mt-8">
                        <AlertDialogCancel className="bg-white/5 border-none rounded-xl font-black uppercase text-[10px] h-12">Abort</AlertDialogCancel>
                        <AlertDialogAction 
                          onClick={() => handleDeleteParent(parent.id, parent.email)}
                          className="bg-primary hover:bg-primary/90 text-white rounded-xl font-black uppercase text-[10px] h-12 px-8"
                        >
                          Confirm Purge
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>

              <div className="flex items-center justify-between pt-6 border-t border-white/5">
                <Badge className="bg-primary/10 text-primary border-primary/20 text-[9px] font-black uppercase tracking-widest px-4 py-1.5 rounded-xl">
                  {parent.studentIds?.length || 0} Linked Scholars
                </Badge>
                <div className="flex -space-x-3">
                   {parent.studentIds?.slice(0, 3).map((sid, i) => (
                     <div key={sid} className="w-8 h-8 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-[10px] font-black text-primary backdrop-blur-sm">
                       {i + 1}
                     </div>
                   ))}
                </div>
              </div>
            </Card>
          ))}
          
          {filteredParents.length === 0 && !loadingParents && (
             <div className="col-span-full text-center py-40 bg-zinc-950/20 rounded-[3rem] border-2 border-dashed border-white/5">
                <ShieldAlert className="text-white/5 mx-auto mb-6" size={80} />
                <p className="text-[11px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-20 italic">Identity registry empty or filtered</p>
             </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
