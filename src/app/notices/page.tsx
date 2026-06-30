
'use client';

import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useCollection, useFirestore, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Megaphone, Plus, Calendar, User, Search, Loader2, Trash2, AlertCircle, Clock } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { collection, query, orderBy, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { Notice, User as UserType, Role } from '@/lib/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { format, isToday, isThisWeek, isThisMonth } from 'date-fns';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export default function NoticesPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<Notice>>({
    title: '',
    content: '',
    audience: 'ALL'
  });

  const profileDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);
  
  const { data: profileData, loading: profileLoading } = useDoc<UserType>(profileDocRef);

  const noticesQuery = useMemoFirebase(() => {
    if (!db || !user || !profileData) return null;
    return query(collection(db, 'notices'), orderBy('timestamp', 'desc'));
  }, [db, user, !!profileData]);

  const { data: notices, loading: loadingNotices, error: queryError } = useCollection<Notice>(noticesQuery);

  const isAdmin = profileData?.role === 'PRIMARY_ADMIN';
  const isTeacher = profileData?.role === 'TEACHER';
  const canPost = isAdmin || isTeacher;

  const filteredNotices = (notices || []).filter(n => {
    const matchesSearch = n.title?.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          n.content?.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;
    
    if (isAdmin) return true;
    if (n.audience === 'ALL') return true;
    if (Array.isArray(n.audience)) {
      return n.audience.includes(profileData?.role as Role);
    }
    return n.audience === profileData?.role;
  });

  const handleSaveNotice = () => {
    if (!db || !canPost || !profileData) return;
    if (!formData.title || !formData.content) {
      toast({ variant: "destructive", title: "Missing Payload", description: "Title and message content required." });
      return;
    }

    setSaving(true);
    const noticeId = `n_${Date.now()}`;
    const docRef = doc(db, 'notices', noticeId);
    const now = new Date();
    const data: Notice = {
      ...formData,
      id: noticeId,
      title: formData.title || '',
      content: formData.content || '',
      audience: formData.audience || 'ALL',
      date: format(now, 'yyyy-MM-dd'),
      timestamp: now.toISOString(),
      authorId: profileData.id,
      authorName: profileData.name,
    };

    setDoc(docRef, data)
      .then(() => {
        toast({ title: "Broadcast Dispatched", description: "Announcement is live with automated temporal data." });
        setIsDialogOpen(false);
        setFormData({ title: '', content: '', audience: 'ALL' });
      })
      .catch((err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path,
          operation: 'create',
          requestResourceData: data,
        }));
      })
      .finally(() => setSaving(false));
  };

  const executeDelete = () => {
    if (!db || !deleteConfirmId || !isAdmin) return;
    const docRef = doc(db, 'notices', deleteConfirmId);
    deleteDoc(docRef)
      .then(() => toast({ title: "Notice Purged" }))
      .catch((err) => errorEmitter.emit('permission-error', new FirestorePermissionError({ path: docRef.path, operation: 'delete' })))
      .finally(() => setDeleteConfirmId(null));
  };

  if (authLoading || profileLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={64} />
        <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Syncing Broadcast Registry...</p>
      </div>
    );
  }

  return (
    <DashboardLayout user={profileData || { role: 'STUDENT', name: 'Member' } as UserType}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black text-white tracking-tight uppercase italic">Notice Command Center</h1>
            <p className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest">Temporal Broadcast Monitoring Enabled</p>
          </div>
          {canPost && (
            <Button className="gap-2 font-black uppercase tracking-widest bg-primary hover:bg-primary/90 rounded-xl h-12 px-6 text-white" onClick={() => setIsDialogOpen(true)}>
              <Plus size={18} /> Dispatch Broadcast
            </Button>
          )}
        </div>

        {queryError && (
          <Alert variant="destructive" className="bg-primary/10 border-primary/20 text-primary rounded-2xl">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle className="font-black uppercase text-xs">Access Restriction</AlertTitle>
            <AlertDescription className="text-[10px] font-bold uppercase">
              The institutional broadcast registry could not be streamed. Verify identity clearance.
            </AlertDescription>
          </Alert>
        )}

        <div className="max-w-md">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
            <Input 
              placeholder="Filter system feeds..." 
              className="pl-10 h-12 bg-white/5 border-white/10 rounded-xl focus-visible:ring-primary font-bold text-white" 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5">
          {loadingNotices ? (
            <div className="text-center py-20 flex flex-col items-center gap-4 text-white">
              <Loader2 className="animate-spin text-primary" size={32} />
              <p className="text-[10px] font-black uppercase tracking-widest">Retrieving Feeds...</p>
            </div>
          ) : filteredNotices.length > 0 ? (
            filteredNotices.map((notice) => {
              const noticeDate = new Date(notice.timestamp);
              const label = isToday(noticeDate) ? "Sent Today" : isThisWeek(noticeDate) ? "This Week" : isThisMonth(noticeDate) ? "This Month" : "Older";
              
              return (
                <Card key={notice.id} className="border-white/5 bg-zinc-950/40 shadow-xl rounded-3xl group relative overflow-hidden backdrop-blur-xl">
                  <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary"></div>
                  <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-4">
                    <div className="space-y-2 pr-12">
                      <CardTitle className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-3">
                        <Megaphone size={20} className="text-primary" />
                        {notice.title}
                      </CardTitle>
                      <div className="flex items-center gap-4 text-[9px] text-muted-foreground uppercase font-black tracking-widest">
                        <span className="flex items-center gap-1.5"><Calendar size={12} className="text-primary" /> {notice.date}</span>
                        <span className="flex items-center gap-1.5"><Clock size={12} className="text-primary" /> {format(noticeDate, 'HH:mm')}</span>
                        <span className="text-primary/60 italic">({label})</span>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest border-primary/20 text-primary bg-primary/5 py-1 px-3 rounded-xl">
                      {notice.audience === 'ALL' ? 'Public' : 'Targeted'}
                    </Badge>
                    
                    {isAdmin && (
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity text-primary hover:text-white hover:bg-primary/20 rounded-xl"
                        onClick={() => setDeleteConfirmId(notice.id)}
                      >
                        <Trash2 size={18} />
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent>
                    <p className="text-white/80 leading-relaxed text-sm whitespace-pre-wrap font-medium">
                      {notice.content}
                    </p>
                    <p className="text-[8px] font-black uppercase text-muted-foreground/30 mt-6 tracking-widest">Dispatched by {notice.authorName}</p>
                  </CardContent>
                </Card>
              );
            })
          ) : (
            <div className="text-center py-24 bg-white/2 rounded-3xl border-2 border-dashed border-white/5 flex flex-col items-center gap-4">
              <Megaphone className="text-white/5" size={80} />
              <h3 className="font-black uppercase tracking-widest text-muted-foreground opacity-20">Feeds are silent</h3>
            </div>
          )}
        </div>
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl sm:max-w-[550px] text-white">
          <DialogHeader>
            <DialogTitle className="text-2xl font-black text-white uppercase italic tracking-tighter">New Institutional Broadcast</DialogTitle>
          </DialogHeader>
          <div className="grid gap-6 py-6">
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Announcement Title</Label>
              <Input value={formData.title} onChange={(e) => setFormData({...formData, title: e.target.value})} className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Payload Message</Label>
              <Textarea value={formData.content} onChange={(e) => setFormData({...formData, content: e.target.value})} className="min-h-[150px] bg-white/5 border-white/10 rounded-xl font-bold text-white" />
            </div>
            <div className="grid gap-2">
              <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Audience Filtering</Label>
              <Select value={formData.audience as string} onValueChange={(v) => setFormData({...formData, audience: v as any})}>
                <SelectTrigger className="h-12 bg-white/5 border-white/10 rounded-xl text-white font-bold">
                  <SelectValue placeholder="Select Recipient Group" />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-white/10 text-white">
                  <SelectItem value="ALL">Institutional Wide</SelectItem>
                  <SelectItem value="STUDENT">Student Network</SelectItem>
                  <SelectItem value="PARENT">Parent Registry</SelectItem>
                  <SelectItem value="TEACHER">Staff Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} className="font-black uppercase tracking-widest text-[10px] text-white">Abort</Button>
            <Button onClick={handleSaveNotice} disabled={saving} className="bg-primary hover:bg-primary/90 font-black uppercase tracking-widest px-8 rounded-xl text-white">
              {saving ? <Loader2 className="animate-spin mr-2" size={16} /> : null}
              Confirm Broadcast
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteConfirmId} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
        <AlertDialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-black text-white uppercase italic">Purge Notice?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/60 font-bold">
              Irreversible action. This announcement will be removed from all institutional dashboard feeds.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white/5 text-white border-none rounded-xl font-black uppercase text-[10px]">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={executeDelete} className="bg-primary hover:bg-primary/90 text-white rounded-xl font-black uppercase text-[10px]">Confirm Purge</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
