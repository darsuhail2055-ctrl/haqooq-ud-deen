export type Role = 'PRIMARY_ADMIN' | 'TEACHER' | 'PARENT' | 'STUDENT';

export type UserStatus = 'Active' | 'Inactive';

export type Gender = 'Male' | 'Female' | null;

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  status?: UserStatus;
  avatar?: string;
  phone?: string;
  address?: string; 
  subject?: string; 
  qualification?: string; 
  className?: string; 
  rollNumber?: string; 
  studentIds?: string[]; 
  gender?: Gender;
  createdAt?: string;
  updatedAt?: string;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  admissionNumber?: string;
  className: string;
  section: string;
  parentId?: string;
  avatar?: string;
  gender: Gender;
  admissionDate?: string;
  updatedAt?: string;
}

export interface Parent {
  id: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  studentIds: string[];
  avatar?: string;
  linkedDate?: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  targetId: string;
  targetEmail: string;
  action: string;
  timestamp: string;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  gender: Gender;
  date: string; // YYYY-MM-DD
  day: string;  // Monday, Tuesday, etc.
  month: string; // YYYY-MM
  year: string; // YYYY
  time: string; // HH:mm (Original marking time)
  status: 'Present' | 'Absent' | 'Late';
  markedBy: string;
  markedByName: string;
  timestamp: string; // Original ISO String
  createdAt: string; // Immutable Creation Date
  updatedAt?: string; // Last modification date
  updatedBy?: string;
  updatedByName?: string;
}

export interface FeeStructure {
  id: string;
  className: string;
  amount: number;
  description: string;
}

export interface FeePayment {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  month: string; // e.g., "2024-03"
  year: string; // YYYY
  amountExpected: number;
  amountPaid: number;
  status: 'Paid' | 'Unpaid' | 'Partial';
  datePaid: string; // YYYY-MM-DD
  timePaid: string; // HH:mm
  recordedBy: string;
  recordedByName: string;
  createdAt: string; // ISO String (Permanent)
  updatedAt: string; // ISO String
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // ISO String
  audience: Role | 'ALL' | Role[];
  authorId: string;
  authorName: string;
}
