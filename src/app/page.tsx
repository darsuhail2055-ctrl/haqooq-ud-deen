'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, AlertCircle, Mail, Code2, QrCode, ShieldCheck } from 'lucide-react';
import { useAuth, useUser, useFirestore } from '@/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc, writeBatch, collection, query, where, getDocs, setDoc } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Role, Gender, User, Student, AuditLog } from '@/lib/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Logo } from '@/components/brand/Logo';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const PRIMARY_ADMIN_EMAIL = 'darsuhail2055@gmail.com';

// Approved Teacher Registry: Only these emails can be granted the Teacher role
const APPROVED_TEACHERS = [
  'zakirhussainshah123@gmail.com',
  'mujeeb123@gmail.com',
  'darsuhail123@gmail.com',
  'daina123@gmail.com',
  'raqeeb123@gmail.com',
  'junaid123@gmail.com',
  'uzair123@gmail.com',
  'zikran123@gmail.com'
];

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('STUDENT');
  const [gender, setGender] = useState<Gender>('Male');
  const [phone, setPhone] = useState('');
  const [className, setClassName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [studentSearch, setStudentSearch] = useState('');

  const router = useRouter();
  const auth = useAuth();
  const db = useFirestore();
  const { user, loading: userLoading } = useUser();
  const { toast } = useToast();

  useEffect(() => {
    if (!userLoading && user) {
      router.push('/dashboard');
    }
  }, [user, userLoading, router]);

  const createAuditLog = (action: string, targetId: string, targetEmail: string) => {
    if (!db) return;
    const logId = `log_${Date.now()}`;
    const logData: AuditLog = {
      id: logId,
      actorId: 'system_unauth',
      actorName: 'Unauthenticated System',
      targetId: targetId,
      targetEmail: targetEmail,
      action,
      timestamp: new Date().toISOString()
    };
    setDoc(doc(db, 'logs', logId), logData);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth || !db) return;
    
    setLoading(true);
    setError(null);

    try {
      if (mode === 'login') {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        const userDoc = await getDoc(doc(db, 'users', cred.user.uid));
        
        if (userDoc.exists() && userDoc.data().status === 'Inactive') {
          setError("Account suspended. Contact system administrator.");
          await auth.signOut();
          setLoading(false);
          return;
        }
        
        toast({ title: "Authorized", description: "Identity verified. Initializing dashboard..." });
        router.push('/dashboard');
      } else {
        await finalizeSignup();
      }
    } catch (err: any) {
      if (err.code === 'auth/invalid-credential') {
        setError("Invalid email or security code.");
      } else if (err.code === 'auth/email-already-in-use') {
        setError("This email identity is already registered.");
      } else {
        setError(err.message || "Institutional verification failed.");
      }
      setLoading(false);
    }
  };

  const finalizeSignup = async () => {
    if (!auth || !db) return;
    try {
      const normalizedEmail = email.toLowerCase();
      const isApprovedTeacher = APPROVED_TEACHERS.includes(normalizedEmail);
      const isPrimaryAdmin = normalizedEmail === PRIMARY_ADMIN_EMAIL.toLowerCase();

      let finalRole: Role = role;

      // Enforcement Logic
      if (isPrimaryAdmin) {
        finalRole = 'PRIMARY_ADMIN';
      } else if (isApprovedTeacher) {
        finalRole = 'TEACHER';
      } else if (role === 'TEACHER') {
        const msg = "Teacher role is restricted to approved accounts only.";
        setError(msg);
        createAuditLog("Rejected Teacher Role Attempt", "N/A", normalizedEmail);
        setLoading(false);
        return;
      }

      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const firebaseUser = userCredential.user;
      
      let linkedStudentIds: string[] = [];
      const batch = writeBatch(db);

      if (finalRole === 'PARENT' && studentSearch) {
        const studentRefCol = collection(db, 'students');
        const q = query(studentRefCol, where('rollNumber', '==', studentSearch));
        const studentSnap = await getDocs(q);
        if (!studentSnap.empty) {
          const studentDoc = studentSnap.docs[0];
          linkedStudentIds.push(studentDoc.id);
          batch.update(doc(db, 'students', studentDoc.id), { parentId: firebaseUser.uid });
        }
      }

      const userProfile: User = {
        id: firebaseUser.uid,
        name: name || 'Institutional Member',
        email: normalizedEmail,
        role: finalRole,
        status: 'Active',
        gender: finalRole === 'STUDENT' ? (gender || 'Male') : null,
        phone: (finalRole === 'TEACHER' || finalRole === 'PARENT') ? (phone || null) : null,
        className: finalRole === 'STUDENT' ? (className || null) : null,
        rollNumber: finalRole === 'STUDENT' ? (rollNumber || null) : null,
        studentIds: linkedStudentIds,
      };

      batch.set(doc(db, 'users', firebaseUser.uid), userProfile);

      if (finalRole === 'STUDENT') {
        const studentRecord: Student = {
          id: firebaseUser.uid,
          name,
          email: normalizedEmail,
          className: className || 'Pending Enrollment',
          rollNumber: rollNumber || `S-${Date.now().toString().slice(-4)}`,
          gender: gender || 'Male',
          section: 'A',
        };
        batch.set(doc(db, 'students', firebaseUser.uid), studentRecord);
      } else if (finalRole === 'PARENT') {
        batch.set(doc(db, 'parents', firebaseUser.uid), {
          id: firebaseUser.uid,
          name,
          email: normalizedEmail,
          phone: phone || null,
          studentIds: linkedStudentIds,
        });
      }

      await batch.commit();
      
      if (finalRole === 'TEACHER') {
        createAuditLog("Teacher Role Authorized", firebaseUser.uid, normalizedEmail);
      }

      const roleMsg = finalRole === 'TEACHER' ? "Teacher Registry Verified" : "Registry Created";
      toast({ title: roleMsg, description: "Your institutional profile is now active." });
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || "Failed to establish registry profile.");
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!auth || !resetEmail) return;
    setResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, resetEmail);
      toast({ title: "Recovery Sent", description: "Check your inbox for the reset link." });
      setIsResetOpen(false);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: "Identity email could not be reached." });
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-black flex flex-col items-center justify-center p-6 overflow-y-auto selection:bg-primary selection:text-white">
      <div className="mb-10 text-center animate-in fade-in slide-in-from-top-4 duration-1000">
        <Logo size={80} showText={false} className="mx-auto mb-6" />
        <h1 className="text-4xl font-black text-white tracking-tighter uppercase italic leading-none mb-2">
          HAQOOQ UD <span className="text-primary">DEEN</span>
        </h1>
        <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-60 italic">DARESGHA INSTITUTIONAL SUITE</p>
      </div>

      <Card className="w-full max-w-lg border-white/5 bg-zinc-950/40 backdrop-blur-3xl rounded-[2.5rem] shadow-2xl overflow-hidden border">
        <CardHeader className="text-center pb-2 border-b border-white/5 bg-white/2">
          <CardTitle className="text-xl font-black text-white uppercase italic tracking-tighter">{mode === 'login' ? 'Authorized Entry' : 'New Registry'}</CardTitle>
          <CardDescription className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground opacity-50">Institutional Credential Verification</CardDescription>
        </CardHeader>
        
        <form onSubmit={handleAuth}>
          <CardContent className="space-y-6 pt-8 px-6 sm:px-10">
            {error && (
              <Alert variant="destructive" className="bg-primary/10 border-primary/20 text-primary rounded-2xl">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription className="text-xs font-bold uppercase">{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Email Registry</Label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40" size={16} />
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-14 bg-white/5 border-white/10 rounded-2xl font-bold text-white pl-12" placeholder="name@institute.com" />
              </div>
            </div>
            
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Security Code</Label>
                {mode === 'login' && (
                  <Dialog open={isResetOpen} onOpenChange={setIsResetOpen}>
                    <DialogTrigger asChild>
                      <Button variant="link" className="px-0 h-auto font-black text-[10px] text-primary uppercase hover:text-white transition-colors" type="button">Lost Code?</Button>
                    </DialogTrigger>
                    <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl text-white">
                      <DialogHeader>
                        <DialogTitle className="font-black uppercase italic tracking-tighter">Security Recovery</DialogTitle>
                        <DialogDescription className="text-xs font-bold uppercase text-muted-foreground">Enter your email to receive a recovery link.</DialogDescription>
                      </DialogHeader>
                      <div className="py-4">
                        <Input placeholder="name@institute.com" className="h-12 bg-white/5 border-white/10 rounded-xl font-bold" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} />
                      </div>
                      <DialogFooter>
                        <Button onClick={handleForgotPassword} disabled={resetLoading} className="w-full bg-primary text-white font-black uppercase tracking-widest text-[10px] h-12 rounded-xl shadow-lg shadow-primary/20">
                          {resetLoading ? <Loader2 className="animate-spin" /> : "Dispatch Recovery Link"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required className="h-14 bg-white/5 border-white/10 rounded-2xl font-bold text-white" />
            </div>

            {mode === 'signup' && (
              <div className="space-y-6 pt-6 border-t border-white/5 animate-in slide-in-from-bottom-2">
                {!APPROVED_TEACHERS.includes(email.toLowerCase()) && email.toLowerCase() !== PRIMARY_ADMIN_EMAIL.toLowerCase() && (
                  <div className="space-y-3">
                    <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Institutional Role</Label>
                    <RadioGroup value={role} onValueChange={(v) => setRole(v as Role)} className="grid grid-cols-3 gap-3">
                      {['STUDENT', 'PARENT', 'TEACHER'].map((r) => (
                        <div key={r} className={cn(
                          "flex items-center space-x-2 border rounded-xl p-3 cursor-pointer transition-all",
                          role === r ? "border-primary bg-primary/10" : "border-white/5 bg-white/5 hover:bg-white/10"
                        )}>
                          <RadioGroupItem value={r} id={`r-${r}`} />
                          <Label htmlFor={`r-${r}`} className="font-black text-[8px] uppercase tracking-widest text-white">{r}</Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </div>
                )}

                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Full Legal Name</Label>
                    <Input value={name} onChange={(e) => setName(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white uppercase" />
                  </div>

                  {role === 'STUDENT' && !APPROVED_TEACHERS.includes(email.toLowerCase()) && email.toLowerCase() !== PRIMARY_ADMIN_EMAIL.toLowerCase() && (
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Grade</Label>
                        <Input value={className} onChange={(e) => setClassName(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold" />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Roll ID</Label>
                        <Input value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-black font-mono text-primary uppercase" />
                      </div>
                    </div>
                  )}

                  {(role === 'PARENT' || role === 'TEACHER' || APPROVED_TEACHERS.includes(email.toLowerCase())) && (
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Contact Phone</Label>
                      <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="555-0123" required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold uppercase" />
                    </div>
                  )}

                  {role === 'PARENT' && !APPROVED_TEACHERS.includes(email.toLowerCase()) && (
                    <div className="space-y-2">
                      <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Child Roll ID (Linkage)</Label>
                      <Input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Search Roll ID..." className="h-12 bg-white/5 border-white/10 rounded-xl font-bold" />
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex flex-col gap-6 p-10 pt-4">
            <Button className="w-full font-black h-16 text-[11px] uppercase tracking-[0.3em] rounded-2xl bg-primary text-white shadow-xl shadow-primary/20 hover:bg-primary/90 transition-all" type="submit" disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : (mode === 'login' ? "Authorize Access" : "Create Registry")}
            </Button>
            
            <div className="w-full flex items-center gap-3">
              <div className="h-px flex-1 bg-white/5"></div>
              <span className="text-[8px] font-black uppercase text-muted-foreground/30">Alternative Access</span>
              <div className="h-px flex-1 bg-white/5"></div>
            </div>

            <Dialog open={isQrModalOpen} onOpenChange={setIsQrModalOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" className="w-full h-14 rounded-2xl border-white/10 bg-white/2 font-black uppercase tracking-widest text-[10px] gap-3 text-white">
                  <QrCode size={18} className="text-primary" /> QR Identity Access
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-zinc-950 border-white/10 rounded-[2.5rem] text-white p-10">
                <DialogHeader>
                  <DialogTitle className="text-2xl font-black uppercase italic tracking-tighter">QR Identity Access</DialogTitle>
                  <DialogDescription className="text-xs font-bold uppercase text-muted-foreground">Synchronize your institutional session via secure QR handshake.</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col items-center justify-center py-12 gap-8">
                  <div className="relative p-6 bg-white rounded-3xl shadow-[0_0_50px_rgba(255,255,255,0.1)]">
                    <QrCode size={200} className="text-black" strokeWidth={1.5} />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-12 h-12 bg-white flex items-center justify-center rounded-xl shadow-2xl border-4 border-white">
                        <Logo size={32} showText={false} />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-primary animate-pulse">
                    <Loader2 size={16} className="animate-spin" />
                    <span className="text-[9px] font-black uppercase tracking-[0.3em]">Awaiting Secure Handshake...</span>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setIsQrModalOpen(false)} className="w-full h-12 rounded-xl font-black uppercase text-[10px] text-white">Cancel Registry Entry</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Button variant="ghost" className="w-full text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-white transition-colors" type="button" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
              {mode === 'login' ? "Register New Identity" : "Return to Authentication"}
            </Button>
          </CardFooter>
        </form>
      </Card>
      
      <div className="mt-12 text-center space-y-4">
        <div className="flex flex-col items-center gap-3">
           <p className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.4em] opacity-40 italic">Developed by Dar Suhail Ashraf</p>
           <p className="text-[10px] font-black text-primary/60 uppercase tracking-[0.4em] italic">Managed by Zakir Hussain Shah</p>
           <div className="flex items-center gap-3 text-primary/40 mt-2">
             <ShieldCheck size={16} />
             <span className="text-[9px] font-black uppercase tracking-widest">Institutional Suite v3.5</span>
           </div>
        </div>
      </div>
    </div>
  );
}
