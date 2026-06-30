
export type Role = 'PRIMARY_ADMIN' | 'TEACHER' | 'PARENT' | 'STUDENT';

export type UserStatus = 'Active' | 'Inactive';

export type Gender = 'Male' | 'Female' | null;

export type NotificationType = 'ATTENDANCE' | 'FEE' | 'NOTICE' | 'SYSTEM' | 'EMERGENCY' | 'ANNOUNCEMENT';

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
  className?: string | null;
  rollNumber?: string | null;
}

export interface Student {
  id: string;
  name: string;
  email: string;
  rollNumber: string;
  className: string;
  section: string;
  parentId?: string | null;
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
  type: NotificationType;
  studentId?: string;
  timestamp: string;
  isRead: boolean;
  senderId?: string;
  senderName?: string;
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
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
  createdAt: string;
}

export interface FeeTransaction {
  id: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  gender: Gender;
  feeAmount: number; 
  amountPaid: number; 
  remainingFee: number; 
  status: 'Paid' | 'Unpaid' | 'Partial';
  date: string;
  time: string;
  timestamp: string;
  recordedBy: string;
  recordedByName: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
  paymentMethod?: string;
  monthId: string; 
  monthName: string; 
  monthStartDate?: string;
  monthEndDate?: string;
  validFrom: string;
  validTo: string;
  createdAt: string;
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
