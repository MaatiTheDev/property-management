export const PROPERTY_TYPES = ['Bedsitter', 'One Bedroom', 'Two Bedroom', 'Three Bedroom', 'Shop', 'Office', 'Mansion'];
export const PROPERTY_STATUSES = ['Available', 'Reserved', 'Rented'];
export const CUSTOMER_TYPES = ['Tenant', 'Prospect', 'Landlord'];
export const LEAD_SOURCES = ['Website', 'Referral', 'Walk-in', 'Social Media', 'Phone', 'Other'];
export const LEAD_STATUSES = ['New', 'Contacted', 'Qualified', 'Converted', 'Lost'];
export const LEASE_STATUSES = ['Pending', 'Active', 'Ended', 'Cancelled'];
export const CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF', 'NGN', 'ZAR', 'AED'];

export const STATUS_COLORS = { Available: '#22c55e', Reserved: '#a855f7', Rented: '#f97316' };
export const TYPE_COLORS = {
  Bedsitter: '#14b8a6', 'One Bedroom': '#3b82f6', 'Two Bedroom': '#22c55e', 'Three Bedroom': '#f59e0b',
  Shop: '#ec4899', Office: '#a78bfa', Mansion: '#ef4444',
};

export const opts = (list) => list.map((v) => [v, v]);
export const INVOICE_KINDS = ['Rent', 'Water', 'Electricity', 'Service Charge', 'Repair', 'Other'];
export const INVOICE_STATUSES = ['Unpaid', 'Partially Paid', 'Overdue', 'Paid'];
export const PAYMENT_METHODS = ['M-Pesa', 'Cash', 'Bank', 'Cheque', 'Other'];
export const MAINTENANCE_CATEGORIES = ['Water', 'Electricity', 'Plumbing', 'Other'];
export const MAINTENANCE_PRIORITIES = ['Low', 'Normal', 'Urgent'];
export const MAINTENANCE_STATUSES = ['Open', 'In Progress', 'Resolved', 'Cancelled'];
