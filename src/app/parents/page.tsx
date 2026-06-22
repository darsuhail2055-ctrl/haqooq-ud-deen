'use client';

import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Plus, Loader2, ShieldCheck, Heart } from 'lucide-react';
import { UserAvatar } from '@/components/ui/user-avatar';
import { doc } from 'firebase/firestore';
import { Parent, User } from '@/lib/types';
import { useRouter } from 'next/navigation';

export default function ParentsPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push('/');
  }, [user, authLoading, router]);

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  const { data: profileData, loading: profileLoading } = useDoc<User>(profileDocRef);

  const isStaff = profileData?.role === 'PRIMARY_ADMIN' || profileData?.role === 'TEACHER';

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

  if (authLoading || profileLoading || (profileData && !isStaff)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Identity Registry...</p>
      </div>
    );
  }

  const filteredParents = (parents || []).filter(p => 
    p.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DashboardLayout user={profileData as User}>
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Parent Network</h1>
          <p className="text-muted-foreground font-black uppercase text-[10px] tracking-widest">Verified Institutional Guardians</p>
        </div>

        <div className="relative max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
          <Input placeholder="Search Guardian Registry..." className="pl-12 h-12 bg-white/5 border-white/10 rounded-2xl text-white text-xs" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {filteredParents.map(parent => (
            <Card key={parent.id} className="bg-zinc-950/40 border-white/5 rounded-[2rem] p-8">
              <div className="flex gap-6">
                <UserAvatar src={parent.avatar} name={parent.name} role="PARENT" size="lg" />
                <div>
                  <h3 className="font-black text-white uppercase italic text-base leading-none mb-4">{parent.name}</h3>
                  <Badge className="bg-primary/10 text-primary border-primary/20 text-[8px] uppercase">{parent.studentIds?.length || 0} Dependents</Badge>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
