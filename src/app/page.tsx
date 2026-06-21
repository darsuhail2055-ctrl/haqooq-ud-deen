
'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, AlertCircle, Search as SearchIcon, KeyRound, Mail, Code2, ArrowRight } from 'lucide-react';
import { useAuth, useUser, useFirestore } from '@/firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc, setDoc, writeBatch, collection, query, where, getDocs } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Role, Gender, User, Student } from '@/lib/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Logo } from '@/components/brand/Logo';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const PRIMARY_ADMIN_EMAIL = 'darsuhail2055@gmail.com';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('STUDENT');
  const [gender, setGender] = useState<Gender>('Male');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [className, setClassName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentNameSearch, setStudentNameSearch] = useState('');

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

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth || !db) return;
    
    setLoading(true);
    setError(null);

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(email)) {
      setError("Please enter a valid institutional email address.");
      setLoading(false);
      return;
    }

    try {
      if (mode === 'login') {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        const userDoc = await getDoc(doc(db, 'users', cred.user.uid));
        
        if (userDoc.exists() && userDoc.data().status === 'Inactive') {
          setError("This account has been suspended. Please contact the system administrator.");
          await auth.signOut();
          setLoading(false);
          return;
        }
        
        toast({ title: "Authorized", description: "Identity verified. Loading your command center..." });
        router.push('/dashboard');
      } else {
        if (!name || name.trim().length < 3) {
          setError("Full name is required for institutional registration.");
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setError("Security code must be at least 6 characters.");
          setLoading(false);
          return;
        }
        await finalizeSignup();
      }
    } catch (err: any) {
      console.error("Auth Failure:", err);
      if (err.code === 'auth/invalid-credential') {
        setError("The email or security code entered is incorrect. Please try again.");
      } else if (err.code === 'auth/email-already-in-use') {
        setError("This email is already registered in our system.");
      } else if (err.code === 'auth/weak-password') {
        setError("The security code is too weak. Use a stronger one.");
      } else {
        setError(err.message || "Institutional credential verification failed.");
      }
      setLoading(false);
    }
  };

  const finalizeSignup = async () => {
    if (!auth || !db) return;
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const firebaseUser = userCredential.user;
      
      const finalRole = email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ? 'PRIMARY_ADMIN' : role;
      let linkedStudentIds: string[] = [];
      const batch = writeBatch(db);

      if (finalRole === 'PARENT' && (studentSearch || studentNameSearch)) {
        const studentRefCol = collection(db, 'students');
        let q;
        if (studentSearch) {
          q = query(studentRefCol, where('rollNumber', '==', studentSearch));
        } else {
          q = query(studentRefCol, where('name', '==', studentNameSearch));
        }
        
        const studentSnap = await getDocs(q);
        if (!studentSnap.empty) {
          const studentDoc = studentSnap.docs[0];
          linkedStudentIds.push(studentDoc.id);
          batch.update(doc(db, 'students', studentDoc.id), { parentId: firebaseUser.uid });
        }
      }

      const userProfile: User = {
        id: firebaseUser.uid,
        name,
        email: email.toLowerCase(),
        role: finalRole,
        status: 'Active',
        gender: finalRole === 'STUDENT' ? (gender || 'Male') : null,
        phone: (finalRole === 'TEACHER' || finalRole === 'PARENT') ? (phone || null) : null,
        subject: finalRole === 'TEACHER' ? (subject || null) : null,
        className: finalRole === 'STUDENT' ? (className || null) : null,
        rollNumber: finalRole === 'STUDENT' ? (rollNumber || null) : null,
        studentIds: linkedStudentIds,
      };

      const cleanProfile = JSON.parse(JSON.stringify(userProfile));
      batch.set(doc(db, 'users', firebaseUser.uid), cleanProfile);

      if (finalRole === 'STUDENT') {
        const studentRecord: Student = {
          id: firebaseUser.uid,
          name,
          email: email.toLowerCase(),
          className: className || 'Unassigned',
          rollNumber: rollNumber || `GEN-${Date.now().toString().slice(-4)}`,
          gender: gender || 'Male',
          section: 'A',
        };
        batch.set(doc(db, 'students', firebaseUser.uid), studentRecord);
      } else if (finalRole === 'PARENT') {
        batch.set(doc(db, 'parents', firebaseUser.uid), {
          id: firebaseUser.uid,
          name,
          email: email.toLowerCase(),
          phone: phone || null,
          studentIds: linkedStudentIds,
        });
      }

      await batch.commit();
      toast({ title: "Registry Created", description: "Institutional identity synchronized successfully." });
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || "Failed to establish institutional profile.");
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!auth || !resetEmail) return;
    
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(resetEmail)) {
      toast({ variant: "destructive", title: "Invalid Email", description: "Please enter a correctly formatted institutional email." });
      return;
    }

    setResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, resetEmail);
      toast({ 
        title: "Recovery Sent", 
        description: "A password reset link has been dispatched to your inbox. Please check your email." 
      });
      setIsResetOpen(false);
      setResetEmail('');
    } catch (err: any) {
      console.error("Reset Failure:", err);
      if (err.code === 'auth/user-not-found') {
        toast({ variant: "destructive", title: "Not Found", description: "No account is registered with this email address." });
      } else {
        toast({ variant: "destructive", title: "Dispatch Failed", description: "We couldn't send the recovery email at this time. Please try again later." });
      }
    } finally {
      setResetLoading(false);
    }
  };

  if (userLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-black gap-6">
        <Loader2 className="animate-spin text-primary" size={60} />
        <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white/40 animate-pulse italic">
          Synchronizing Registry...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black flex flex-col items-center justify-center p-4 selection:bg-primary/30">
      <div className="mb-12 flex flex-col items-center text-center space-y-6 animate-in fade-in slide-in-from-top-4 duration-700">
        <Logo size={100} showText={false} />
        <div className="space-y-2">
          <h1 className="text-5xl font-black text-white tracking-tighter uppercase italic leading-none">
            DARESGHA HAQOOQ UD <span className="text-primary">DEEN</span>
          </h1>
          <div className="space-y-1">
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground opacity-60 italic"> INSTITUTIONAL SECURITY SUITE </p>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-primary"> ZAKIR HUSSAIN SHAH </p>
          </div>
        </div>
      </div>

      <Card className="w-full max-w-lg shadow-2xl border-white/5 bg-zinc-950/40 backdrop-blur-3xl overflow-y-auto max-h-[90vh] rounded-3xl border">
        <CardHeader className="text-center pb-2 border-b border-white/5 bg-white/2">
          <CardTitle className="text-2xl font-black text-white tracking-tight uppercase italic">
            {mode === 'login' ? 'Authorized Access' : 'Institutional Registry'}
          </CardTitle>
          <CardDescription className="text-muted-foreground font-bold tracking-tight text-[10px] uppercase opacity-70 mt-1">
            System Identity Verification & Guarding
          </CardDescription>
        </CardHeader>
        
        <form onSubmit={handleAuth}>
          <CardContent className="space-y-6 pt-8 px-8">
            {error && (
              <Alert variant="destructive" className="bg-primary/10 border-primary/20 text-primary rounded-2xl animate-in zoom-in-95">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle className="font-black text-[10px] uppercase tracking-widest">Security Exception</AlertTitle>
                <AlertDescription className="text-[11px] font-bold opacity-80 uppercase">{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="email" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Institutional Email</Label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40" size={16} />
                <Input id="email" type="email" placeholder="name@institute.com" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl focus-visible:ring-primary focus-visible:border-primary text-white font-bold pl-12" />
              </div>
            </div>
            
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Security Code</Label>
                {mode === 'login' && (
                  <Dialog open={isResetOpen} onOpenChange={setIsResetOpen}>
                    <DialogTrigger asChild>
                      <Button variant="link" className="px-0 font-black text-[10px] text-primary uppercase tracking-tighter" type="button">Forgot Code?</Button>
                    </DialogTrigger>
                    <DialogContent className="bg-zinc-950 border-white/10 rounded-3xl border text-white">
                      <DialogHeader>
                        <DialogTitle className="text-xl font-black uppercase italic text-white tracking-tight">Recovery Dispatch</DialogTitle>
                        <DialogDescription className="text-muted-foreground font-bold uppercase text-[10px] tracking-widest">
                          A password reset link will be sent to your registered institutional email.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 py-6">
                        <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">Identity Email</Label>
                          <div className="relative">
                            <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-primary" size={16} />
                            <Input placeholder="name@institute.com" className="pl-12 h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white border-white/5" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} />
                          </div>
                        </div>
                      </div>
                      <DialogFooter>
                        <Button onClick={handleForgotPassword} disabled={resetLoading || !resetEmail} className="w-full h-12 rounded-xl bg-primary hover:bg-primary/90 font-black uppercase tracking-widest text-[10px] shadow-lg text-white border-none">
                          {resetLoading ? <Loader2 className="animate-spin mr-2" size={16} /> : <KeyRound className="mr-2" size={16} />}
                          Dispatch Recovery Link
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
              <div className="relative">
                <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-primary/40 z-10" size={16} />
                <PasswordInput id="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl focus-visible:ring-primary focus-visible:border-primary text-white font-bold pl-12" />
              </div>
            </div>

            {mode === 'signup' && (
              <div className="space-y-8 pt-8 border-t border-white/5 animate-in fade-in slide-in-from-bottom-2 duration-500">
                <div className="space-y-3">
                  <Label className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">Assigned Institutional Role</Label>
                  <RadioGroup value={role} onValueChange={(v) => setRole(v as Role)} className="grid grid-cols-3 gap-3">
                    {['STUDENT', 'PARENT', 'TEACHER'].map((r) => (
                      <div key={r} className={cn(
                        "flex items-center space-x-2 border-2 rounded-2xl p-4 cursor-pointer transition-all",
                        role === r ? "border-primary bg-primary/10" : "border-white/5 bg-white/5 hover:border-white/20"
                      )}>
                        <RadioGroupItem value={r} id={`r-${r}`} className="text-primary border-primary" />
                        <Label htmlFor={`r-${r}`} className="cursor-pointer font-black text-[9px] uppercase tracking-widest text-white">{r}</Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>

                <div className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="name" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Legal Full Name</Label>
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white uppercase" />
                  </div>

                  {role === 'STUDENT' && (
                    <div className="space-y-6 animate-in zoom-in-95">
                      <div className="space-y-3">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Identity Gender</Label>
                        <RadioGroup value={gender as string} onValueChange={(v) => setGender(v as Gender)} className="flex gap-6">
                          {['Male', 'Female'].map((g) => (
                            <div key={g} className="flex items-center space-x-3">
                              <RadioGroupItem value={g} id={`g-${g}`} className="border-primary text-primary" />
                              <Label htmlFor={`g-${g}`} className="font-bold text-white text-xs uppercase">{g === 'Male' ? 'Boy' : 'Girl'}</Label>
                            </div>
                          ))}
                        </RadioGroup>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="class" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Grade Level</Label>
                          <Input id="class" placeholder="Grade 10" value={className} onChange={(e) => setClassName(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="roll" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Roll Identifier</Label>
                          <Input id="roll" placeholder="R-2024-001" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-primary font-mono uppercase" />
                        </div>
                      </div>
                    </div>
                  )}

                  {role === 'PARENT' && (
                    <div className="space-y-6 animate-in zoom-in-95">
                      <div className="space-y-2">
                        <Label htmlFor="phone" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Contact Registry</Label>
                        <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white" />
                      </div>
                      <div className="space-y-3 p-5 rounded-2xl bg-primary/5 border border-primary/20">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-primary flex items-center gap-2">
                          <SearchIcon size={14} /> Link Student Identity
                        </Label>
                        <div className="space-y-3">
                          <Input placeholder="Search by Roll ID" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} className="h-12 bg-black/40 border-white/5 rounded-xl text-xs font-bold font-mono text-white" />
                          <Input placeholder="Search by Full Name" value={studentNameSearch} onChange={(e) => setStudentNameSearch(e.target.value)} className="h-12 bg-black/40 border-white/5 rounded-xl text-xs font-bold text-white uppercase" />
                        </div>
                      </div>
                    </div>
                  )}

                  {role === 'TEACHER' && (
                    <div className="space-y-2 animate-in zoom-in-95">
                      <Label htmlFor="subject" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Department / Subject</Label>
                      <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Arabic / Islamic Studies" required className="h-12 bg-white/5 border-white/10 rounded-xl font-bold text-white uppercase" />
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex flex-col gap-6 pt-8 pb-10 px-8">
            <Button className="w-full font-black h-14 text-[11px] uppercase tracking-[0.25em] shadow-xl rounded-2xl transition-all hover:scale-[1.01] bg-primary text-white border-none group" type="submit" disabled={loading}>
              {loading ? <Loader2 className="animate-spin mr-2" size={18} /> : mode === 'login' ? "Authorize Identity" : "Establish Profile"}
              {!loading && <ArrowRight className="ml-2 group-hover:translate-x-1 transition-transform" size={16} />}
            </Button>
            <Button variant="ghost" className="w-full text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground hover:text-white hover:bg-white/5 rounded-xl" type="button" onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login');
              setError(null);
            }}>
              {mode === 'login' ? "Join Institutional Registry" : "Return to Authentication"}
            </Button>
          </CardFooter>
        </form>
      </Card>
      
      <div className="mt-12 text-center space-y-4">
        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.4em] opacity-40 italic"> 
          DARESGHA HAQOOQ UD DEEN • ZAKIR HUSSAIN SHAH 
        </p>
        <div className="flex items-center justify-center gap-3 text-[9px] font-black uppercase tracking-widest text-primary/60">
          <Code2 size={12} />
          <span>Developed by Dar Suhail Ashraf</span>
        </div>
      </div>
    </div>
  );
}
