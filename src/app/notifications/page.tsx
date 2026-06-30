
'use client';

import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Bell, CheckCircle2, Trash2, Clock, 
  AlertCircle, Wallet, ClipboardCheck, Megaphone,
  Loader2, Check, Send, Users, User as UserIcon, GraduationCap, Heart, ShieldAlert
} from 'lucide-react';
import { collection, doc, query, where, orderBy, updateDoc, deleteDoc, writeBatch, getDocs } from 'firebase/firestore';
import { NotificationRecord, User as UserType, NotificationType } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function NotificationsPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
  const [isDispatchOpen, setIsDispatchOpen] = useState(false);
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    title: '',
    body: '',
    type: 'ANNOUNCEMENT' as NotificationType,
    recipientGroup: 'ALL' as 'ALL' | 'PARENTS' | 'TEACHERS' | 'STUDENTS' | 'SPECIFIC',
    specificUserId: ''
  });

  const profileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, loading: profileLoading } = useDoc<UserType>(profileRef);

  const notificationsQuery = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return query(
      collection(db, 'notifications'), 
      where('recipientId', '==', user.uid),
      orderBy('timestamp', 'desc')
    );
  }, [db, user?.uid]);
  
  const { data: notifications, loading: loadingNotifications } = useCollection<NotificationRecord>(notificationsQuery);

  const isStaff = profile?.role === 'PRIMARY_ADMIN' || profile?.role === 'TEACHER';

  const handleMarkAsRead = (id: string) => {
    if (!db) return;
    updateDoc(doc(db, 'notifications', id), { isRead: true });
  };

  const handleMarkAllRead = async () => {
    if (!db || !notifications) return;
    const batch = writeBatch(db);
    notifications.forEach(n => {
      if (!n.isRead) batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    try {
      await batch.commit();
      toast({ title: 'All marked as read' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Batch failed' });
    }
  };

  const handleDelete = (id: string) => {
    if (!db) return;
    deleteDoc(doc(db, 'notifications', id));
    toast({ title: 'Notification purged' });
  };

  const handleDispatch = async () => {
    if (!db || !profile || !isStaff) return;
    if (!dispatchForm.title || !dispatchForm.body) {
      toast({ variant: 'destructive', title: 'Payload Missing', description: 'Title and message required.' });
      return;
    }

    setDispatchLoading(true);
    try {
      const usersRef = collection(db, 'users');
      let targetUids: string[] = [];

      if (dispatchForm.recipientGroup === 'SPECIFIC' && dispatchForm.specificUserId) {
        targetUids = [dispatchForm.specificUserId];
      } else {
        let q;
        if (dispatchForm.recipientGroup === 'PARENTS') q = query(usersRef, where('role', '==', 'PARENT'));
        else if (dispatchForm.recipientGroup === 'TEACHERS') q = query(usersRef, where('role', '==', 'TEACHER'));
        else if (dispatchForm.recipientGroup === 'STUDENTS') q = query(usersRef, where('role', '==', 'STUDENT'));
        else q = query(usersRef);

        const snap = await getDocs(q);
        targetUids = snap.docs.map(d => d.id);
      }

      const batch = writeBatch(db);
      const timestamp = new Date().toISOString();

      targetUids.forEach(uid => {
        const notifId = `alert_${Date.now()}_${uid.slice(0, 5)}`;
        const notifRef = doc(db, 'notifications', notifId);
        const data: NotificationRecord = {
          id: notifId,
          recipientId: uid,
          title: dispatchForm.title,
          body: dispatchForm.body,
          type: dispatchForm.type,
          timestamp,
          isRead: false,
          senderId: profile.id,
          senderName: profile.name
        };
        batch.set(notifRef, data);
      });

      await batch.commit();
      toast({ title: 'Broadcast Dispatched', description: `Handshake completed for ${targetUids.length} recipients.` });
      setIsDispatchOpen(false);
      setDispatchForm({ title: '', body: '', type: 'ANNOUNCEMENT', recipientGroup: 'ALL', specificUserId: '' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Dispatch Failure' });
    } finally {
      setDispatchLoading(false);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'ATTENDANCE': return <ClipboardCheck className="text-primary" />;
      case 'FEE': return <Wallet className="text-green-500" />;
      case 'NOTICE': return <Megaphone className="text-blue-500" />;
      case 'EMERGENCY': return <ShieldAlert className="text-primary animate-pulse" />;
      case 'ANNOUNCEMENT': return <Megaphone className="text-amber-500" />;
      default: return <Bell className="text-muted-foreground" />;
    }
  };

  if (authLoading || profileLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-black">
        <Loader2 className="animate-spin text-primary" size={48} />
      </div>
    );
  }

  return (
    <DashboardLayout user={profile as UserType}>
      <div className="space-y-10 pb-32">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Alert Center</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">INSTITUTIONAL DEVICE SYNCHRONIZATION</p>
          </div>
          <div className="flex gap-3">
             {isStaff && (
               <Button 
                onClick={() => setIsDispatchOpen(true)}
                className="h-12 rounded-2xl bg-primary text-white font-black uppercase text-[10px] px-6 shadow-xl shadow-primary/20"
               >
                <Send className="mr-2" size={16} /> Dispatch Alert
               </Button>
             )}
             <Button 
                variant="outline" 
                onClick={handleMarkAllRead}
                disabled={!notifications?.some(n => !n.isRead)}
                className="h-12 rounded-2xl border-white/10 text-white font-black uppercase text-[10px] px-6"
             >
                <Check className="mr-2" size={16} /> Mark All Read
             </Button>
          </div>
        </div>

        <Card className="border-white/5 bg-zinc-950/40 rounded-[2.5rem] overflow-hidden shadow-2xl border">
          <CardContent className="p-0">
            {loadingNotifications ? (
              <div className="flex justify-center py-32"><Loader2 className="animate-spin text-primary" size={40} /></div>
            ) : notifications && notifications.length > 0 ? (
              <div className="divide-y divide-white/5">
                {notifications.map((n) => (
                  <div key={n.id} className={cn("p-8 flex items-start gap-6 transition-colors hover:bg-white/2 relative group", !n.isRead && "bg-white/5")}>
                    {!n.isRead && <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary" />}
                    <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center shrink-0 border border-white/5">
                      {getIcon(n.type)}
                    </div>
                    <div className="flex-1 space-y-1 pr-12">
                      <div className="flex items-center gap-3">
                        <h3 className={cn("font-black uppercase italic tracking-tight text-sm", n.isRead ? "text-white/60" : "text-white")}>{n.title}</h3>
                        <Badge variant="outline" className={cn("text-[8px] font-black uppercase tracking-widest border-white/10 py-0.5", n.type === 'EMERGENCY' && "bg-primary text-white border-none")}>
                          {n.type}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground font-medium leading-relaxed">{n.body}</p>
                      <div className="flex items-center gap-4 pt-3">
                        <div className="flex items-center gap-1.5 text-[9px] font-black text-muted-foreground/40 uppercase">
                          <Clock size={12} /> {format(new Date(n.timestamp), 'MMM d, HH:mm')}
                        </div>
                        {n.senderName && (
                          <div className="flex items-center gap-1.5 text-[9px] font-black text-primary/40 uppercase italic">
                            <UserIcon size={12} /> From: {n.senderName}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {!n.isRead && (
                        <Button size="icon" variant="ghost" className="h-10 w-10 text-primary rounded-xl" onClick={() => handleMarkAsRead(n.id)}>
                          <CheckCircle2 size={18} />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" className="h-10 w-10 text-muted-foreground hover:text-primary rounded-xl" onClick={() => handleDelete(n.id)}>
                        <Trash2 size={18} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-40 text-center space-y-4">
                <Bell className="mx-auto text-white/5" size={80} />
                <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-30 italic">No historical alerts in this registry</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Dispatch Modal */}
        <Dialog open={isDispatchOpen} onOpenChange={setIsDispatchOpen}>
          <DialogContent className="bg-zinc-950 border-white/10 rounded-[3rem] text-white p-10 max-w-2xl">
            <DialogHeader className="pb-6 border-b border-white/5">
              <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter flex items-center gap-4">
                <Send className="text-primary" /> Institutional Dispatch
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-6 py-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground">Alert Classification</Label>
                  <Select value={dispatchForm.type} onValueChange={(v) => setDispatchForm({...dispatchForm, type: v as NotificationType})}>
                    <SelectTrigger className="h-12 bg-white/5 border-white/10 rounded-xl font-bold">
                      <SelectValue placeholder="Select Type" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-white/10 text-white">
                      <SelectItem value="ANNOUNCEMENT">Announcement</SelectItem>
                      <SelectItem value="EMERGENCY">Emergency Alert</SelectItem>
                      <SelectItem value="FEE">Fee Reminder</SelectItem>
                      <SelectItem value="ATTENDANCE">Attendance Update</SelectItem>
                      <SelectItem value="SYSTEM">System Sync</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground">Target Registry</Label>
                  <Select value={dispatchForm.recipientGroup} onValueChange={(v) => setDispatchForm({...dispatchForm, recipientGroup: v as any})}>
                    <SelectTrigger className="h-12 bg-white/5 border-white/10 rounded-xl font-bold">
                      <SelectValue placeholder="Select Group" />
                    </SelectTrigger>
                    <SelectContent className="bg-zinc-900 border-white/10 text-white">
                      <SelectItem value="ALL">All Network</SelectItem>
                      <SelectItem value="PARENTS">Parent Registry</SelectItem>
                      <SelectItem value="TEACHERS">Staff Network</SelectItem>
                      <SelectItem value="STUDENTS">Scholar Registry</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground">Alert Heading</Label>
                <Input 
                  placeholder="e.g. Urgent System Maintenance" 
                  className="h-12 bg-white/5 border-white/10 rounded-xl font-bold uppercase"
                  value={dispatchForm.title}
                  onChange={(e) => setDispatchForm({...dispatchForm, title: e.target.value})}
                />
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground">Message Payload</Label>
                <Textarea 
                  placeholder="Provide detailed institutional instruction..." 
                  className="min-h-[120px] bg-white/5 border-white/10 rounded-xl font-medium"
                  value={dispatchForm.body}
                  onChange={(e) => setDispatchForm({...dispatchForm, body: e.target.value})}
                />
              </div>
            </div>
            <DialogFooter className="gap-4">
              <Button variant="ghost" onClick={() => setIsDispatchOpen(false)} className="font-black uppercase text-[10px] text-white">Abort</Button>
              <Button 
                onClick={handleDispatch} 
                disabled={dispatchLoading}
                className="bg-primary text-white px-10 h-14 rounded-2xl font-black uppercase text-[10px] shadow-2xl shadow-primary/40"
              >
                {dispatchLoading ? <Loader2 className="animate-spin mr-2" /> : <Send className="mr-2" size={16} />}
                Dispatch Alert Handshake
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
