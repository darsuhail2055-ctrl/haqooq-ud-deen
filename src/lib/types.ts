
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
}

export interface Parent {
  id: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  studentIds: string[];
  avatar?: string;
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
  id?: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  gender: Gender;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  year: string; // YYYY
  time: string;
  status: 'Present' | 'Absent' | 'Late';
  markedBy: string;
  markedByName: string;
  timestamp: string;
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
  amountExpected: number;
  amountPaid: number;
  status: 'Paid' | 'Unpaid' | 'Partial';
  datePaid?: string;
  recordedBy: string;
  recordedByName: string;
  updatedAt: string;
}
