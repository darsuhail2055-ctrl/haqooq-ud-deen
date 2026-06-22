'use client';

import React, { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Role, Gender } from '@/lib/types';
import { User as UserIcon, GraduationCap, ShieldCheck, Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

interface UserAvatarProps {
  src?: string | null;
  name?: string;
  role?: Role;
  gender?: Gender;
  className?: string;
  fallbackClassName?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const getDefaultAvatar = (role?: Role, gender?: Gender) => {
  if (role === 'STUDENT') {
    return gender === 'Female' 
      ? 'https://picsum.photos/seed/student-girl-hq/200/200' 
      : 'https://picsum.photos/seed/student-boy-hq/200/200';
  }
  if (role === 'TEACHER') return 'https://picsum.photos/seed/teacher-hq/200/200';
  if (role === 'PARENT') return 'https://picsum.photos/seed/parent-hq/200/200';
  return 'https://picsum.photos/seed/admin-hq/200/200';
};

const getRoleIcon = (role?: Role) => {
  switch (role) {
    case 'STUDENT': return <GraduationCap size={20} />;
    case 'TEACHER': return <ShieldCheck size={20} />;
    case 'PARENT': return <Heart size={20} />;
    default: return <UserIcon size={20} />;
  }
};

export function UserAvatar({ 
  src, 
  name, 
  role, 
  gender, 
  className, 
  fallbackClassName,
  size = 'md' 
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const initials = name ? name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : '?';
  
  const sizeClasses = {
    sm: 'w-8 h-8 rounded-lg',
    md: 'w-10 h-10 rounded-2xl',
    lg: 'w-16 h-16 rounded-[1.5rem]',
    xl: 'w-24 h-24 rounded-[2rem]'
  };

  const finalSrc = src && !imgError ? src : getDefaultAvatar(role, gender);

  return (
    <Avatar className={cn(sizeClasses[size], "border border-white/10 shadow-2xl overflow-hidden", className)}>
      <AvatarImage 
        src={finalSrc} 
        alt={name} 
        className="object-cover w-full h-full"
        onError={() => setImgError(true)}
        data-ai-hint="profile picture"
      />
      <AvatarFallback className={cn("bg-primary/5 text-primary font-black uppercase italic", fallbackClassName)}>
        {initials || getRoleIcon(role)}
      </AvatarFallback>
    </Avatar>
  );
}
