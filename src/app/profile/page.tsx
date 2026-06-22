'use client';

import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useUser, useFirestore, useDoc, useMemoFirebase, useStorage } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UserAvatar } from '@/components/ui/user-avatar';
import { Mail, Shield, Save, Loader2, Image as ImageIcon, Camera, Upload } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { User, Gender, Role } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useState, useEffect, useRef } from 'react';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export default function ProfilePage() {
  const { user } = useUser();
  const db = useFirestore();
  const storage = useStorage();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const userDocRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'users', user.uid);
  }, [db, user]);

  const { data: userData, loading } = useDoc<any>(userDocRef);
  
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    role: '' as Role,
    avatar: '',
    gender: 'Male' as Gender,
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (userData) {
      setFormData({
        name: userData.name || '',
        email: userData.email || '',
        role: (userData.role || 'STUDENT') as Role,
        avatar: userData.avatar || '',
        gender: userData.gender || 'Male',
      });
    } else if (user) {
      setFormData(prev => ({ ...prev, email: user.email || '', role: 'STUDENT' }));
    }
  }, [userData, user]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !storage || !user) return;

    // Validation
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      toast({ variant: 'destructive', title: 'Invalid File', description: 'Please upload JPG, PNG, or WebP.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) { // 2MB
      toast({ variant: 'destructive', title: 'File Too Large', description: 'Maximum size is 2MB.' });
      return;
    }

    setUploading(true);
    try {
      const storageRef = ref(storage, `avatars/${user.uid}/${Date.now()}_${file.name}`);
      const snapshot = await uploadBytes(storageRef, file);
      const url = await getDownloadURL(snapshot.ref);
      
      setFormData(prev => ({ ...prev, avatar: url }));
      toast({ title: "Image Uploaded", description: "Save changes to apply permanently." });
    } catch (err) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Upload Failed', description: 'Could not sync image to storage.' });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveProfile = () => {
    if (!db || !user) return;
    setSaving(true);
    
    const docRef = doc(db, 'users', user.uid);
    const payload = JSON.parse(JSON.stringify({
      ...formData,
      id: user.uid,
    }));

    setDoc(docRef, payload, { merge: true })
      .then(() => {
        toast({ title: "Profile synchronized", description: "Institutional registry updated." });
      })
      .catch(async (err) => {
        errorEmitter.emit('permission-error', new FirestorePermissionError({
          path: docRef.path,
          operation: 'update',
          requestResourceData: payload,
        }));
      })
      .finally(() => setSaving(false));
  };

  if (!user) return null;

  return (
    <DashboardLayout user={{ ...formData, id: user.uid } as User}>
      <div className="max-w-2xl mx-auto space-y-12 pb-24">
        <div className="space-y-2">
          <h1 className="text-4xl font-black text-white italic uppercase tracking-tighter">Identity Management</h1>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">INSTITUTIONAL CREDENTIAL REGISTRY</p>
        </div>

        <Card className="border-white/5 bg-zinc-950/40 rounded-[3rem] overflow-hidden backdrop-blur-3xl shadow-2xl border">
          <CardHeader className="flex flex-col sm:flex-row items-center gap-10 p-12 border-b border-white/5 bg-white/2">
            <div className="relative group">
              <UserAvatar 
                src={formData.avatar} 
                name={formData.name} 
                role={formData.role} 
                gender={formData.gender} 
                size="xl"
                className="ring-4 ring-primary/20"
              />
              <div className="absolute inset-0 bg-black/60 rounded-[2rem] opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                {uploading ? <Loader2 className="animate-spin text-primary" size={32} /> : <Camera className="text-white" size={32} />}
              </div>
              <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                accept="image/*" 
                onChange={handleFileUpload}
              />
            </div>
            <div className="text-center sm:text-left space-y-3">
              <CardTitle className="text-3xl font-black text-white uppercase italic tracking-tighter">
                {formData.name || 'System Member'}
              </CardTitle>
              <div className="flex items-center justify-center sm:justify-start gap-3">
                <Shield size={16} className="text-primary" /> 
                <span className="font-black uppercase tracking-[0.2em] text-[10px] text-muted-foreground">
                  {formData.role?.replace('_', ' ')}
                </span>
              </div>
              <Button 
                variant="outline" 
                size="sm" 
                className="h-10 rounded-xl bg-white/5 border-white/10 font-black uppercase text-[9px] tracking-widest gap-2"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <Upload size={14} /> Update Identity Image
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-12 space-y-10">
            {loading ? (
              <div className="flex flex-col items-center py-12 gap-4">
                <Loader2 className="animate-spin text-primary" size={48} />
                <p className="text-[10px] font-black uppercase tracking-widest animate-pulse">Establishing Registry Link...</p>
              </div>
            ) : (
              <>
                <div className="grid gap-8">
                  <div className="grid gap-3">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Legal Display Name</Label>
                    <Input 
                      value={formData.name} 
                      onChange={(e) => setFormData({...formData, name: e.target.value})} 
                      placeholder="Enter legal name..."
                      className="h-14 bg-white/5 border-white/10 rounded-2xl font-black text-white uppercase tracking-tight pl-6"
                    />
                  </div>
                  {formData.role === 'STUDENT' && (
                    <div className="grid gap-4">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Gender Identity</Label>
                      <RadioGroup value={formData.gender as string} onValueChange={(v) => setFormData({...formData, gender: v as Gender})} className="flex gap-10 bg-white/5 p-6 rounded-2xl border border-white/5">
                        <div className="flex items-center space-x-3">
                          <RadioGroupItem value="Male" id="prof-g-boy" className="border-primary text-primary h-5 w-5" />
                          <Label htmlFor="prof-g-boy" className="font-black uppercase text-[10px] tracking-widest">Male</Label>
                        </div>
                        <div className="flex items-center space-x-3">
                          <RadioGroupItem value="Female" id="prof-g-girl" className="border-primary text-primary h-5 w-5" />
                          <Label htmlFor="prof-g-girl" className="font-black uppercase text-[10px] tracking-widest">Female</Label>
                        </div>
                      </RadioGroup>
                    </div>
                  )}
                  <div className="grid gap-3">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Identity Image URL (Advanced)</Label>
                    <div className="relative">
                      <ImageIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40" size={18} />
                      <Input 
                        value={formData.avatar} 
                        onChange={(e) => setFormData({...formData, avatar: e.target.value})} 
                        placeholder="https://institutional-storage.com/image.jpg"
                        className="h-14 bg-white/5 border-white/10 rounded-2xl font-bold text-white pl-12"
                      />
                    </div>
                    <p className="text-[9px] text-muted-foreground font-black uppercase tracking-widest opacity-40">Direct URL override for external assets.</p>
                  </div>
                </div>

                <div className="grid gap-8 sm:grid-cols-2 pt-8 border-t border-white/5">
                  <div className="grid gap-3 opacity-50">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Auth Email Registry</Label>
                    <div className="relative">
                      <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40" size={18} />
                      <Input value={formData.email} disabled className="h-14 bg-black/50 border-white/5 rounded-2xl font-black pl-12 text-white/50" />
                    </div>
                  </div>
                  <div className="grid gap-3 opacity-50">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">System Clearance</Label>
                    <div className="relative">
                      <Shield className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40" size={18} />
                      <Input value={formData.role?.replace('_', ' ')} disabled className="h-14 bg-black/50 border-white/5 rounded-2xl font-black pl-12 uppercase text-white/50" />
                    </div>
                  </div>
                </div>
                
                <div className="pt-10 flex justify-end">
                  <Button className="gap-3 font-black px-12 h-16 bg-primary hover:bg-primary/90 text-white rounded-2xl uppercase tracking-[0.2em] text-[10px] shadow-2xl shadow-primary/20 transition-all" onClick={handleSaveProfile} disabled={saving || uploading}>
                    {saving ? <Loader2 className="animate-spin" size={20} /> : <Save size={20} />}
                    Synchronize Registry
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
