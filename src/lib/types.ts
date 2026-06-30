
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
  fcmToken?: string;
  studentIds?: string[]; 
  gender?: Gender;
  createdAt?: string;
  updatedAt?: string;
  totalFee?: number;
  paidFee?: number;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  className: string;
  section: string;
  parentId?: string;
  avatar?: string;
  gender: Gender;
  totalFee?: number;
  paidFee?: number;
}

export interface NotificationRecord {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  type: 'ATTENDANCE' | 'FEE' | 'NOTICE' | 'SYSTEM';
  studentId?: string;
  timestamp: string;
  isRead: boolean;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  gender: Gender;
  date: string;
  day: string;
  month: string;
  year: string;
  time: string;
  status: 'Present' | 'Absent' | 'Late';
  markedBy: string;
  markedByName: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FeeTransaction {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  gender: Gender;
  feeAmount: number; // The total fee assigned for the month
  amountPaid: number; // The amount paid in THIS transaction
  remainingFee: number; // Remaining balance after THIS transaction
  status: 'Paid' | 'Unpaid' | 'Partial' | 'Settled';
  date: string;
  time: string;
  timestamp: string;
  recordedBy: string;
  recordedByName: string;
  paymentMethod?: string;
  monthId: string; // e.g. "2024-06"
  monthName: string; // e.g. "June 2024"
  monthStartDate: string;
  monthEndDate: string;
  validFrom: string;
  validTo: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  date: string;
  timestamp: string;
  audience: Role | 'ALL' | Role[];
  authorId: string;
  authorName: string;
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
