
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
  Loader2, Check
} from 'lucide-react';
import { collection, doc, query, where, orderBy, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { NotificationRecord, User as UserType } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

export default function NotificationsPage() {
  const { user, loading: authLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  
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

  const handleMarkAsRead = async (id: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'notifications', id), { isRead: true });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Action Failed' });
    }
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

  const handleDelete = async (id: string) => {
    if (!db) return;
    try {
      await deleteDoc(doc(db, 'notifications', id));
      toast({ title: 'Notification purged' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Purge failed' });
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'ATTENDANCE': return <ClipboardCheck className="text-primary" />;
      case 'FEE': return <Wallet className="text-green-500" />;
      case 'NOTICE': return <Megaphone className="text-blue-500" />;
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
      <div className="space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-3xl font-black text-white italic uppercase tracking-tighter">Alert Center</h1>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-primary italic">INSTITUTIONAL DEVICE SYNCHRONIZATION</p>
          </div>
          <div className="flex gap-3">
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
                        <Badge variant="outline" className="text-[8px] font-black uppercase tracking-widest border-white/10 py-0.5">{n.type}</Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground font-medium leading-relaxed">{n.body}</p>
                      <div className="flex items-center gap-2 pt-2 text-[9px] font-black text-muted-foreground/40 uppercase">
                        <Clock size={12} /> {format(new Date(n.timestamp), 'MMM d, HH:mm')}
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
      </div>
    </DashboardLayout>
  );
}
